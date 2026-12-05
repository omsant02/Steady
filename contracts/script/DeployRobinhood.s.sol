// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {Script, console} from "forge-std/Script.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";
import {IHooks} from "@uniswap/v4-core/src/interfaces/IHooks.sol";
import {IPoolManager} from "@uniswap/v4-core/src/interfaces/IPoolManager.sol";
import {Hooks} from "@uniswap/v4-core/src/libraries/Hooks.sol";
import {FullMath} from "@uniswap/v4-core/src/libraries/FullMath.sol";
import {TickMath} from "@uniswap/v4-core/src/libraries/TickMath.sol";
import {PoolKey} from "@uniswap/v4-core/src/types/PoolKey.sol";
import {Currency} from "@uniswap/v4-core/src/types/Currency.sol";
import {ModifyLiquidityParams} from "@uniswap/v4-core/src/types/PoolOperation.sol";
import {PoolModifyLiquidityTest} from "@uniswap/v4-core/src/test/PoolModifyLiquidityTest.sol";

import {OracleGuardHook} from "../src/guard/OracleGuardHook.sol";
import {IAggregatorV3} from "../src/interfaces/IAggregatorV3.sol";
import {SwapHelper} from "../src/swap/SwapHelper.sol";
import {MockFeed} from "../src/mocks/MockFeed.sol";
import {MockMorpho} from "../src/mocks/MockMorpho.sol";
import {StockVault} from "../src/spoke/StockVault.sol";

/// @notice Deploys the Robinhood-chain side of Steady (testnet): oracle feed, guard hook, USDG/TSLA pool
///         with liquidity, swap helper, USDG yield vault and the stock vault. Reads contracts/.env.
contract DeployRobinhood is Script {
    uint256 internal constant PRICE_SCALE = 1e20; // USDG(6) / TSLA(18) / oracle(8)
    uint24 internal constant POOL_FEE = 3000; // 0.3%
    int24 internal constant TICK_SPACING = 60;
    int24 internal constant HALF_RANGE = 600; // liquidity covers about +-6% around the start price

    struct Cfg {
        address deployer;
        address operator;
        address usdg;
        address tsla;
        IPoolManager manager;
        uint256 oraclePrice; // 8 decimals
    }

    function run() external {
        uint256 pk = vm.envUint("PRIVATE_KEY");
        Cfg memory c = Cfg({
            deployer: vm.addr(pk),
            operator: vm.envAddress("OPERATOR"),
            usdg: vm.envAddress("USDG"),
            tsla: vm.envAddress("TSLA"),
            manager: IPoolManager(vm.envAddress("POOL_MANAGER")),
            oraclePrice: vm.envOr("ORACLE_PRICE", uint256(250e8))
        });
        require(c.usdg < c.tsla, "USDG must sort below TSLA");

        vm.startBroadcast(pk);

        MockFeed feed = new MockFeed(int256(c.oraclePrice));
        OracleGuardHook hook = _deployHook(c, feed);
        (PoolKey memory key, uint160 sqrtPriceX96) = _initPool(c, hook);
        _addLiquidity(c, key, sqrtPriceX96);

        SwapHelper helper = new SwapHelper(c.manager);
        hook.setGuarded(address(helper), true);

        MockMorpho morpho = new MockMorpho(IERC20(c.usdg), "Mock Morpho USDG", "mUSDG");
        StockVault vault = _deployVault(c, key, helper, morpho);

        vm.stopBroadcast();

        console.log("MockFeed:        ", address(feed));
        console.log("OracleGuardHook: ", address(hook));
        console.log("SwapHelper:      ", address(helper));
        console.log("MockMorpho:      ", address(morpho));
        console.log("StockVault:      ", address(vault));
        console.log("owner/operator:  ", c.deployer, c.operator);
    }

    /// @dev The hook address must carry the beforeSwap and afterSwap permission bits, so mine a CREATE2 salt.
    function _deployHook(Cfg memory c, MockFeed feed) internal returns (OracleGuardHook hook) {
        uint256 maxAge = vm.envOr("MAX_AGE", uint256(6 hours));
        uint256 maxAmountIn = vm.envOr("MAX_AMOUNT_IN", uint256(50e6)); // 50 USDG per guarded buy
        uint256 maxDeviationBps = vm.envOr("MAX_DEVIATION_BPS", uint256(300)); // 3%

        bytes memory initCode = abi.encodePacked(
            type(OracleGuardHook).creationCode,
            abi.encode(address(c.manager), address(feed), c.deployer, PRICE_SCALE, maxAge, maxAmountIn, maxDeviationBps)
        );
        (address expected, bytes32 salt) =
            _mineSalt(initCode, uint160(Hooks.BEFORE_SWAP_FLAG | Hooks.AFTER_SWAP_FLAG));

        hook = new OracleGuardHook{salt: salt}(
            c.manager, IAggregatorV3(address(feed)), c.deployer, PRICE_SCALE, maxAge, maxAmountIn, maxDeviationBps
        );
        require(address(hook) == expected, "hook address mismatch");
    }

    /// @dev Find a CREATE2 salt (via the standard deterministic deployer) whose address has exactly `flags`
    ///      in its low 14 bits, which is how Uniswap v4 reads a hook's permissions.
    function _mineSalt(bytes memory initCode, uint160 flags) internal pure returns (address hookAddr, bytes32 salt) {
        bytes32 initCodeHash = keccak256(initCode);
        for (uint256 i = 0; i < 1_000_000; i++) {
            salt = bytes32(i);
            hookAddr = address(
                uint160(uint256(keccak256(abi.encodePacked(bytes1(0xff), CREATE2_FACTORY, salt, initCodeHash))))
            );
            if ((uint160(hookAddr) & Hooks.ALL_HOOK_MASK) == flags) return (hookAddr, salt);
        }
        revert("no salt found");
    }

    /// @dev Start the pool exactly at the oracle price, so the guard sees zero deviation before any swap.
    ///      Raw pool price (TSLA units per USDG unit) = 1e20 / oraclePrice.
    function _initPool(Cfg memory c, OracleGuardHook hook)
        internal
        returns (PoolKey memory key, uint160 sqrtPriceX96)
    {
        key = PoolKey({
            currency0: Currency.wrap(c.usdg),
            currency1: Currency.wrap(c.tsla),
            fee: POOL_FEE,
            tickSpacing: TICK_SPACING,
            hooks: IHooks(address(hook))
        });
        uint256 ratioX192 = FullMath.mulDiv(PRICE_SCALE, uint256(1) << 192, c.oraclePrice);
        sqrtPriceX96 = uint160(Math.sqrt(ratioX192));
        c.manager.initialize(key, sqrtPriceX96);
    }

    function _addLiquidity(Cfg memory c, PoolKey memory key, uint160 sqrtPriceX96) internal {
        int24 tick = TickMath.getTickAtSqrtPrice(sqrtPriceX96);
        int24 center = (tick / TICK_SPACING) * TICK_SPACING;

        PoolModifyLiquidityTest lp = new PoolModifyLiquidityTest(c.manager);
        IERC20(c.usdg).approve(address(lp), type(uint256).max);
        IERC20(c.tsla).approve(address(lp), type(uint256).max);

        // about 163 USDG + 0.65 TSLA at the default price
        lp.modifyLiquidity(
            key,
            ModifyLiquidityParams({
                tickLower: center - HALF_RANGE,
                tickUpper: center + HALF_RANGE,
                liquidityDelta: int256(vm.envOr("LIQUIDITY", uint256(3.5e14))),
                salt: bytes32(0)
            }),
            ""
        );
    }

    function _deployVault(Cfg memory c, PoolKey memory key, SwapHelper helper, MockMorpho morpho)
        internal
        returns (StockVault)
    {
        address[] memory toks = new address[](1);
        toks[0] = c.tsla;
        PoolKey[] memory keys = new PoolKey[](1);
        keys[0] = key;
        return new StockVault(c.deployer, c.operator, toks, keys, address(helper), c.usdg, address(morpho));
    }
}