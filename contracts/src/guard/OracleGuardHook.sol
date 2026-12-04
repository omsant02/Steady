// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {IHooks} from "@uniswap/v4-core/src/interfaces/IHooks.sol";
import {IPoolManager} from "@uniswap/v4-core/src/interfaces/IPoolManager.sol";
import {PoolKey} from "@uniswap/v4-core/src/types/PoolKey.sol";
import {SwapParams} from "@uniswap/v4-core/src/types/PoolOperation.sol";
import {BalanceDelta} from "@uniswap/v4-core/src/types/BalanceDelta.sol";
import {BeforeSwapDelta, BeforeSwapDeltaLibrary} from "@uniswap/v4-core/src/types/BeforeSwapDelta.sol";
import {PoolIdLibrary} from "@uniswap/v4-core/src/types/PoolId.sol";
import {StateLibrary} from "@uniswap/v4-core/src/libraries/StateLibrary.sol";
import {IAggregatorV3} from "../interfaces/IAggregatorV3.sol";
import {PriceMath} from "../lib/PriceMath.sol";

/// @title OracleGuardHook
/// @notice Uniswap v4 hook that guards swaps made by registered senders. The registered sender is
///         the contract that calls PoolManager.swap (the SwapHelper), so every swap routed through
///         the helper is checked. Other senders pass untouched.
///
/// Rules for a guarded swap:
///  - the oracle must be fresh and positive (before and after the swap)
///  - exact-input buys (token0 -> token1) may not exceed `maxAmountIn`
///  - after the swap the pool price must be within `maxDeviationBps` of the oracle price
contract OracleGuardHook {
    using StateLibrary for IPoolManager;
    using PoolIdLibrary for PoolKey;

    IPoolManager public immutable manager;
    IAggregatorV3 public immutable feed;
    address public immutable owner;
    uint256 public immutable priceScale; // 1e20 for USDG(6)/TSLA(18)/oracle(8)
    uint256 public immutable maxAge; // seconds
    uint256 public immutable maxAmountIn; // raw token0 units, exact-input zeroForOne swaps

    uint256 public maxDeviationBps;
    mapping(address => bool) public guarded;

    event GuardedSet(address indexed sender, bool on);
    event MaxDeviationSet(uint256 bps);
    event GuardChecked(address indexed sender, uint256 poolPrice, uint256 oraclePrice, uint256 deviationBps);

    error NotManager();
    error NotOwner();
    error ZeroAddress();
    error InvalidConfig();
    error StaleOracle(uint256 updatedAt, uint256 nowTs);
    error BadOraclePrice();
    error SwapTooLarge(uint256 amountIn, uint256 cap);
    error PriceDeviationTooHigh(uint256 deviationBps, uint256 maxBps);

    constructor(
        IPoolManager _manager,
        IAggregatorV3 _feed,
        address _owner,
        uint256 _priceScale,
        uint256 _maxAge,
        uint256 _maxAmountIn,
        uint256 _maxDeviationBps
    ) {
        if (address(_manager) == address(0) || address(_feed) == address(0) || _owner == address(0)) {
            revert ZeroAddress();
        }
        if (_priceScale == 0 || _maxAge == 0 || _maxAmountIn == 0) revert InvalidConfig();
        manager = _manager;
        feed = _feed;
        owner = _owner;
        priceScale = _priceScale;
        maxAge = _maxAge;
        maxAmountIn = _maxAmountIn;
        maxDeviationBps = _maxDeviationBps;
    }

    modifier onlyManager() {
        if (msg.sender != address(manager)) revert NotManager();
        _;
    }

    modifier onlyOwner() {
        if (msg.sender != owner) revert NotOwner();
        _;
    }

    function setGuarded(address sender, bool on) external onlyOwner {
        guarded[sender] = on;
        emit GuardedSet(sender, on);
    }

    function setMaxDeviationBps(uint256 bps) external onlyOwner {
        maxDeviationBps = bps;
        emit MaxDeviationSet(bps);
    }

    function _oraclePrice() internal view returns (uint256) {
        (, int256 answer,, uint256 updatedAt,) = feed.latestRoundData();
        if (answer <= 0) revert BadOraclePrice();
        if (block.timestamp - updatedAt > maxAge) revert StaleOracle(updatedAt, block.timestamp);
        return uint256(answer);
    }

    function beforeSwap(address sender, PoolKey calldata, SwapParams calldata params, bytes calldata)
        external
        view
        onlyManager
        returns (bytes4, BeforeSwapDelta, uint24)
    {
        if (guarded[sender]) {
            _oraclePrice(); // reverts if stale or bad
            if (params.zeroForOne && params.amountSpecified < 0) {
                uint256 amountIn = uint256(-params.amountSpecified);
                if (amountIn > maxAmountIn) revert SwapTooLarge(amountIn, maxAmountIn);
            }
        }
        return (IHooks.beforeSwap.selector, BeforeSwapDeltaLibrary.ZERO_DELTA, 0);
    }

    function afterSwap(address sender, PoolKey calldata key, SwapParams calldata, BalanceDelta, bytes calldata)
        external
        onlyManager
        returns (bytes4, int128)
    {
        if (guarded[sender]) {
            uint256 oracle = _oraclePrice();
            (uint160 sqrtPriceX96,,,) = manager.getSlot0(key.toId());
            uint256 poolPrice = PriceMath.token0PerToken1(sqrtPriceX96, priceScale);
            uint256 dev = PriceMath.deviationBps(poolPrice, oracle);
            if (dev > maxDeviationBps) revert PriceDeviationTooHigh(dev, maxDeviationBps);
            emit GuardChecked(sender, poolPrice, oracle, dev);
        }
        return (IHooks.afterSwap.selector, 0);
    }
}