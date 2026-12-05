// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {IHooks} from "@uniswap/v4-core/src/interfaces/IHooks.sol";
import {IPoolManager} from "@uniswap/v4-core/src/interfaces/IPoolManager.sol";
import {Hooks} from "@uniswap/v4-core/src/libraries/Hooks.sol";
import {CustomRevert} from "@uniswap/v4-core/src/libraries/CustomRevert.sol";
import {TickMath} from "@uniswap/v4-core/src/libraries/TickMath.sol";
import {BalanceDelta} from "@uniswap/v4-core/src/types/BalanceDelta.sol";
import {SwapParams} from "@uniswap/v4-core/src/types/PoolOperation.sol";
import {PoolSwapTest} from "@uniswap/v4-core/src/test/PoolSwapTest.sol";

import {OracleGuardHook} from "../../src/guard/OracleGuardHook.sol";
import {IAggregatorV3} from "../../src/interfaces/IAggregatorV3.sol";
import {RHBase} from "./RHBase.sol";

contract OracleGuardHookTest is RHBase {
    PoolSwapTest internal router; // an unguarded sender

    function setUp() public override {
        super.setUp();
        router = new PoolSwapTest(manager);
        usdg.approve(address(router), type(uint256).max);
    }

    // ---------- helpers ----------

    /// @dev The PoolManager wraps a hook revert in WrappedError(hook, hookSelector, reason, details).
    function _wrapped(bytes4 hookSelector, bytes memory inner) internal view returns (bytes memory) {
        return abi.encodeWithSelector(
            CustomRevert.WrappedError.selector,
            address(hook),
            hookSelector,
            inner,
            abi.encodeWithSelector(Hooks.HookCallFailed.selector)
        );
    }

    function _oracle() internal view returns (int256 answer) {
        (, answer,,,) = feed.latestRoundData();
    }

    function _unguardedBuy(uint256 usdgIn) internal {
        router.swap(
            key,
            SwapParams({
                zeroForOne: true,
                amountSpecified: -int256(usdgIn),
                sqrtPriceLimitX96: TickMath.MIN_SQRT_PRICE + 1
            }),
            PoolSwapTest.TestSettings({takeClaims: false, settleUsingBurn: false}),
            ""
        );
    }

    // ---------- constructor ----------

    function test_constructor_storesConfig() public view {
        assertEq(address(hook.manager()), address(manager));
        assertEq(address(hook.feed()), address(feed));
        assertEq(hook.owner(), address(this));
        assertEq(hook.priceScale(), PRICE_SCALE);
        assertEq(hook.maxAge(), MAX_AGE);
        assertEq(hook.maxAmountIn(), MAX_AMOUNT_IN);
        assertEq(hook.maxDeviationBps(), MAX_DEVIATION_BPS);
    }

    function test_constructor_revertsOnZeroAddresses() public {
        IPoolManager m = IPoolManager(address(manager));
        IAggregatorV3 f = IAggregatorV3(address(feed));

        vm.expectRevert(OracleGuardHook.ZeroAddress.selector);
        new OracleGuardHook(IPoolManager(address(0)), f, address(this), PRICE_SCALE, MAX_AGE, MAX_AMOUNT_IN, 200);

        vm.expectRevert(OracleGuardHook.ZeroAddress.selector);
        new OracleGuardHook(m, IAggregatorV3(address(0)), address(this), PRICE_SCALE, MAX_AGE, MAX_AMOUNT_IN, 200);

        vm.expectRevert(OracleGuardHook.ZeroAddress.selector);
        new OracleGuardHook(m, f, address(0), PRICE_SCALE, MAX_AGE, MAX_AMOUNT_IN, 200);
    }

    function test_constructor_revertsOnZeroConfig() public {
        IPoolManager m = IPoolManager(address(manager));
        IAggregatorV3 f = IAggregatorV3(address(feed));

        vm.expectRevert(OracleGuardHook.InvalidConfig.selector);
        new OracleGuardHook(m, f, address(this), 0, MAX_AGE, MAX_AMOUNT_IN, 200);

        vm.expectRevert(OracleGuardHook.InvalidConfig.selector);
        new OracleGuardHook(m, f, address(this), PRICE_SCALE, 0, MAX_AMOUNT_IN, 200);

        vm.expectRevert(OracleGuardHook.InvalidConfig.selector);
        new OracleGuardHook(m, f, address(this), PRICE_SCALE, MAX_AGE, 0, 200);
    }

    // ---------- owner controls ----------

    function test_setGuarded_onlyOwner() public {
        vm.prank(trader);
        vm.expectRevert(OracleGuardHook.NotOwner.selector);
        hook.setGuarded(trader, true);
    }

    function test_setGuarded_setsFlagAndEmits() public {
        vm.expectEmit(true, false, false, true, address(hook));
        emit OracleGuardHook.GuardedSet(trader, true);
        hook.setGuarded(trader, true);
        assertTrue(hook.guarded(trader));

        hook.setGuarded(trader, false);
        assertFalse(hook.guarded(trader));
    }

    function test_setMaxDeviationBps_onlyOwner() public {
        vm.prank(trader);
        vm.expectRevert(OracleGuardHook.NotOwner.selector);
        hook.setMaxDeviationBps(500);
    }

    function test_setMaxDeviationBps_updatesAndEmits() public {
        vm.expectEmit(false, false, false, true, address(hook));
        emit OracleGuardHook.MaxDeviationSet(500);
        hook.setMaxDeviationBps(500);
        assertEq(hook.maxDeviationBps(), 500);
    }

    // ---------- only the PoolManager may call the callbacks ----------

    function test_beforeSwap_onlyManager() public {
        SwapParams memory p = SwapParams({zeroForOne: true, amountSpecified: -1, sqrtPriceLimitX96: 0});
        vm.prank(trader);
        vm.expectRevert(OracleGuardHook.NotManager.selector);
        hook.beforeSwap(trader, key, p, "");
    }

    function test_afterSwap_onlyManager() public {
        SwapParams memory p = SwapParams({zeroForOne: true, amountSpecified: -1, sqrtPriceLimitX96: 0});
        vm.prank(trader);
        vm.expectRevert(OracleGuardHook.NotManager.selector);
        hook.afterSwap(trader, key, p, BalanceDelta.wrap(0), "");
    }

    // ---------- guarded swaps: happy path ----------

    function test_guardedBuy_withinLimits_succeeds() public {
        uint256 usdgBefore = usdg.balanceOf(trader);
        uint256 tslaBefore = tsla.balanceOf(trader);

        uint256 out = _buy(trader, 100e6);

        assertGt(out, 0);
        assertEq(usdg.balanceOf(trader), usdgBefore - 100e6);
        assertEq(tsla.balanceOf(trader), tslaBefore + out);
    }

    function test_guardedSell_succeeds() public {
        uint256 tslaBefore = tsla.balanceOf(trader);
        uint256 out = _sell(trader, 1e18);

        assertGt(out, 0);
        assertEq(tsla.balanceOf(trader), tslaBefore - 1e18);
    }

    function test_guardedSwap_emitsGuardChecked() public {
        vm.expectEmit(true, false, false, false, address(hook));
        emit OracleGuardHook.GuardChecked(address(helper), 0, 0, 0);
        _buy(trader, 100e6);
    }

    // ---------- oracle freshness and sanity ----------

    function test_staleOracle_blocksGuardedSwap() public {
        uint256 staleTs = block.timestamp - MAX_AGE - 1;
        feed.setUpdatedAt(staleTs);

        vm.expectRevert(
            _wrapped(
                IHooks.beforeSwap.selector,
                abi.encodeWithSelector(OracleGuardHook.StaleOracle.selector, staleTs, block.timestamp)
            )
        );
        _buy(trader, 100e6);
    }

    function test_oracleExactlyAtMaxAge_stillPasses() public {
        feed.setUpdatedAt(block.timestamp - MAX_AGE);
        assertGt(_buy(trader, 100e6), 0);
    }

    function test_refreshingOracle_unblocksSwaps() public {
        int256 p = _oracle();
        feed.setUpdatedAt(block.timestamp - MAX_AGE - 1);

        vm.expectPartialRevert(CustomRevert.WrappedError.selector);
        _buy(trader, 100e6);

        feed.setPrice(p); // same price, fresh timestamp
        assertGt(_buy(trader, 100e6), 0);
    }

    function test_zeroOraclePrice_blocksGuardedSwap() public {
        feed.setPrice(0);
        vm.expectRevert(_wrapped(IHooks.beforeSwap.selector, abi.encodeWithSelector(OracleGuardHook.BadOraclePrice.selector)));
        _buy(trader, 100e6);
    }

    function test_negativeOraclePrice_blocksGuardedSwap() public {
        feed.setPrice(-1);
        vm.expectRevert(_wrapped(IHooks.beforeSwap.selector, abi.encodeWithSelector(OracleGuardHook.BadOraclePrice.selector)));
        _buy(trader, 100e6);
    }

    // ---------- size cap (buys only) ----------

    function test_buyAtCap_succeeds() public {
        assertGt(_buy(trader, MAX_AMOUNT_IN), 0);
    }

    function test_buyAboveCap_reverts() public {
        vm.expectRevert(
            _wrapped(
                IHooks.beforeSwap.selector,
                abi.encodeWithSelector(OracleGuardHook.SwapTooLarge.selector, MAX_AMOUNT_IN + 1, MAX_AMOUNT_IN)
            )
        );
        _buy(trader, MAX_AMOUNT_IN + 1);
    }

    function test_sellIsNotCapped() public {
        // 4.5 TSLA is worth more than the 1,000 USDG buy cap, but sells are not size-capped
        assertGt(_sell(trader, 4.5e18), 0);
    }

    // ---------- price deviation (checked after the swap) ----------

    function test_poolMovesPastLimit_reverts() public {
        hook.setMaxDeviationBps(50); // a 1,000 USDG buy moves this pool about 1.2%

        vm.expectPartialRevert(CustomRevert.WrappedError.selector);
        _buy(trader, MAX_AMOUNT_IN);
    }

    function test_raisingLimit_letsSameSwapThrough() public {
        hook.setMaxDeviationBps(50);
        vm.expectPartialRevert(CustomRevert.WrappedError.selector);
        _buy(trader, MAX_AMOUNT_IN);

        hook.setMaxDeviationBps(300);
        assertGt(_buy(trader, MAX_AMOUNT_IN), 0);
    }

    function test_oracleFarFromPool_reverts() public {
        feed.setPrice(_oracle() * 105 / 100); // oracle 5% above the pool

        vm.expectPartialRevert(CustomRevert.WrappedError.selector);
        _buy(trader, 10e6);
    }

    function test_oracleSlightlyOffPool_passes() public {
        feed.setPrice(_oracle() * 101 / 100); // 1% off, limit is 2%
        assertGt(_buy(trader, 10e6), 0);
    }

    // ---------- unguarded senders pass untouched ----------

    function test_unguardedSender_ignoresStaleOracle() public {
        feed.setUpdatedAt(block.timestamp - MAX_AGE - 1);
        _unguardedBuy(100e6); // would revert if guarded
    }

    function test_unguardedSender_ignoresSizeCap() public {
        _unguardedBuy(5_000e6); // five times the cap
    }

    function test_unguardedSender_ignoresDeviation() public {
        feed.setPrice(_oracle() * 120 / 100); // oracle 20% off
        _unguardedBuy(100e6);
    }

    function test_unregisteringHelper_removesGuard() public {
        hook.setGuarded(address(helper), false);
        feed.setUpdatedAt(block.timestamp - MAX_AGE - 1);
        assertGt(_buy(trader, 100e6), 0);
    }

    // ---------- fuzz ----------

    function testFuzz_buyUnderCap_succeedsWhenOracleMatchesPool(uint256 amount) public {
        amount = bound(amount, 1e6, MAX_AMOUNT_IN);
        assertGt(_buy(trader, amount), 0);
    }

    function testFuzz_smallSell_succeedsWhenOracleMatchesPool(uint256 amount) public {
        amount = bound(amount, 1e15, 4e18);
        assertGt(_sell(trader, amount), 0);
    }
}