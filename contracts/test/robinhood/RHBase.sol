// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {Test} from "forge-std/Test.sol";
import {IHooks} from "@uniswap/v4-core/src/interfaces/IHooks.sol";
import {PoolManager} from "@uniswap/v4-core/src/PoolManager.sol";
import {PoolKey} from "@uniswap/v4-core/src/types/PoolKey.sol";
import {Currency} from "@uniswap/v4-core/src/types/Currency.sol";
import {ModifyLiquidityParams} from "@uniswap/v4-core/src/types/PoolOperation.sol";
import {Hooks} from "@uniswap/v4-core/src/libraries/Hooks.sol";
import {TickMath} from "@uniswap/v4-core/src/libraries/TickMath.sol";
import {PoolModifyLiquidityTest} from "@uniswap/v4-core/src/test/PoolModifyLiquidityTest.sol";

import {OracleGuardHook} from "../../src/guard/OracleGuardHook.sol";
import {SwapHelper} from "../../src/swap/SwapHelper.sol";
import {MockFeed} from "../../src/mocks/MockFeed.sol";
import {PriceMath} from "../../src/lib/PriceMath.sol";
import {MockERC20} from "../mocks/MockERC20.sol";

/// @notice Shared setup for the Robinhood-side tests: a real local PoolManager, the OracleGuardHook
///         at a flagged address, USDG (6 decimals) / TSLA (18 decimals) at their real testnet
///         addresses (so USDG sorts below TSLA, as on-chain), a funded pool, and a guarded SwapHelper.
abstract contract RHBase is Test {
    // Same addresses as Robinhood testnet, so token ordering matches production.
    address internal constant USDG_ADDR = 0x7E955252E15c84f5768B83c41a71F9eba181802F;
    address internal constant TSLA_ADDR = 0xC9f9c86933092BbbfFF3CCb4b105A4A94bf3Bd4E;

    // Hook config
    uint256 internal constant PRICE_SCALE = 1e20; // USDG(6) / TSLA(18) / oracle(8)
    uint256 internal constant MAX_AGE = 1 hours;
    uint256 internal constant MAX_AMOUNT_IN = 1_000e6; // 1,000 USDG per guarded buy
    uint256 internal constant MAX_DEVIATION_BPS = 200; // 2%

    // Pool config: 0.3% fee, tick near ~250 USDG per TSLA
    uint24 internal constant POOL_FEE = 3000;
    int24 internal constant TICK_SPACING = 60;
    int24 internal constant INIT_TICK = 221_100;
    int24 internal constant RANGE = 6_000;
    uint256 internal constant LIQUIDITY = 1e16;

    PoolManager internal manager;
    PoolModifyLiquidityTest internal lpRouter;
    SwapHelper internal helper;
    OracleGuardHook internal hook;
    MockFeed internal feed;
    MockERC20 internal usdg;
    MockERC20 internal tsla;
    PoolKey internal key;

    address internal trader = makeAddr("trader");

    function setUp() public virtual {
        vm.warp(1_000_000); // room for stale-oracle tests

        manager = new PoolManager(address(this));
        lpRouter = new PoolModifyLiquidityTest(manager);
        helper = new SwapHelper(manager);

        // Tokens at their real addresses
        deployCodeTo("MockERC20.sol", abi.encode("Global Dollar", "USDG", uint8(6)), USDG_ADDR);
        deployCodeTo("MockERC20.sol", abi.encode("Tesla", "TSLA", uint8(18)), TSLA_ADDR);
        usdg = MockERC20(USDG_ADDR);
        tsla = MockERC20(TSLA_ADDR);

        // Hook at an address whose low bits are exactly BEFORE_SWAP | AFTER_SWAP
        feed = new MockFeed(250e8);
        address hookAddr = address(uint160(Hooks.BEFORE_SWAP_FLAG | Hooks.AFTER_SWAP_FLAG) | (uint160(0x4444) << 144));
        deployCodeTo(
            "OracleGuardHook.sol",
            abi.encode(address(manager), address(feed), address(this), PRICE_SCALE, MAX_AGE, MAX_AMOUNT_IN, MAX_DEVIATION_BPS),
            hookAddr
        );
        hook = OracleGuardHook(hookAddr);

        // Pool
        key = PoolKey({
            currency0: Currency.wrap(USDG_ADDR),
            currency1: Currency.wrap(TSLA_ADDR),
            fee: POOL_FEE,
            tickSpacing: TICK_SPACING,
            hooks: IHooks(hookAddr)
        });
        uint160 initSqrtPrice = TickMath.getSqrtPriceAtTick(INIT_TICK);
        manager.initialize(key, initSqrtPrice);

        // Oracle starts exactly at the pool price, so deviation is zero before any swap
        feed.setPrice(int256(PriceMath.token0PerToken1(initSqrtPrice, PRICE_SCALE)));

        // Liquidity (this contract is the LP)
        usdg.mint(address(this), 1_000_000e6);
        tsla.mint(address(this), 10_000e18);
        usdg.approve(address(lpRouter), type(uint256).max);
        tsla.approve(address(lpRouter), type(uint256).max);
        lpRouter.modifyLiquidity(
            key,
            ModifyLiquidityParams({
                tickLower: INIT_TICK - RANGE,
                tickUpper: INIT_TICK + RANGE,
                liquidityDelta: int256(LIQUIDITY),
                salt: bytes32(0)
            }),
            ""
        );

        // Swaps are made by the SwapHelper, so that is the sender the hook must guard
        hook.setGuarded(address(helper), true);

        // A trader with funds, approved to the helper
        usdg.mint(trader, 100_000e6);
        tsla.mint(trader, 10e18);
        vm.startPrank(trader);
        usdg.approve(address(helper), type(uint256).max);
        tsla.approve(address(helper), type(uint256).max);
        vm.stopPrank();
    }

    /// @dev exact-input buy of TSLA with USDG
    function _buy(address who, uint256 usdgIn) internal returns (uint256 tslaOut) {
        vm.prank(who);
        tslaOut = helper.swapExactIn(key, true, usdgIn, 0);
    }

    /// @dev exact-input sell of TSLA for USDG
    function _sell(address who, uint256 tslaIn) internal returns (uint256 usdgOut) {
        vm.prank(who);
        usdgOut = helper.swapExactIn(key, false, tslaIn, 0);
    }
}