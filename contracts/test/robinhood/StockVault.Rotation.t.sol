// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {CustomRevert} from "@uniswap/v4-core/src/libraries/CustomRevert.sol";

import {StockVault} from "../../src/spoke/StockVault.sol";
import {SwapHelper} from "../../src/swap/SwapHelper.sol";
import {VaultBase} from "./VaultBase.sol";

/// @notice Rotation: sell stock for USDG, park it, bring it back, buy the stock again.
///         Alice deposits 10 TSLA in setUp; the operator rotates part of it.
contract StockVaultRotationTest is VaultBase {
    uint256 internal constant AMT = 10e18;

    function setUp() public override {
        super.setUp();
        vm.prank(alice);
        vault.deposit(TSLA_ADDR, AMT, StockVault.RiskTier.Balanced);
    }

    // ---------- helpers ----------
    // Note: read any view values BEFORE vm.prank, since a prank applies to the very next call.

    function _rotate(uint256 stock) internal returns (uint256 got) {
        uint256 before = usdg.balanceOf(address(vault));
        vm.prank(operator);
        vault.sellToUsdg(TSLA_ADDR, stock, 0);
        got = usdg.balanceOf(address(vault)) - before;
    }

    function _park(uint256 amount) internal {
        vm.prank(operator);
        vault.parkUsdg(TSLA_ADDR, amount);
    }

    function _unparkAll() internal {
        uint256 shares = vault.parkedShares(TSLA_ADDR);
        vm.prank(operator);
        vault.unparkUsdg(TSLA_ADDR, shares);
    }

    function _buyBack(uint256 usdgAmount, uint256 restore) internal {
        vm.prank(operator);
        vault.buyBackStock(TSLA_ADDR, usdgAmount, restore);
    }

    function _oracle() internal view returns (int256 answer) {
        (, answer,,,) = feed.latestRoundData();
    }

    /// @dev the vault always holds at least what it owes: unrotated principal plus the yield reserve
    function _assertSolvent() internal view {
        uint256 owedOut = (vault.totalBalance(TSLA_ADDR) - vault.rotatedStock(TSLA_ADDR)) + vault.yieldReserve(TSLA_ADDR);
        assertGe(tsla.balanceOf(address(vault)), owedOut);
    }

    // ---------- sellToUsdg ----------

    function test_sell_movesStockIntoIdleUsdg() public {
        uint256 got = _rotate(4e18);

        assertGt(got, 0);
        assertEq(tsla.balanceOf(address(vault)), AMT - 4e18);
        assertEq(vault.rotatedStock(TSLA_ADDR), 4e18);
        assertEq(vault.usdgIdle(TSLA_ADDR), got);
        assertEq(usdg.balanceOf(address(vault)), got);
        _assertSolvent();
    }

    function test_sell_doesNotChangeUserBooks() public {
        _rotate(4e18);
        assertEq(vault.balanceOf(alice, TSLA_ADDR), AMT);
        assertEq(vault.totalBalance(TSLA_ADDR), AMT);
    }

    function test_sell_emitsRotated() public {
        vm.expectEmit(true, false, false, false, address(vault));
        emit StockVault.Rotated(TSLA_ADDR, 0, 0);
        vm.prank(operator);
        vault.sellToUsdg(TSLA_ADDR, 4e18, 0);
    }

    function test_sell_leavesNoHelperAllowance() public {
        _rotate(4e18);
        assertEq(tsla.allowance(address(vault), address(helper)), 0);
    }

    function test_sell_revertsOnZero() public {
        vm.prank(operator);
        vm.expectRevert(StockVault.ZeroAmount.selector);
        vault.sellToUsdg(TSLA_ADDR, 0, 0);
    }

    function test_sell_revertsOnTokenNotAllowed() public {
        vm.prank(operator);
        vm.expectRevert(StockVault.TokenNotAllowed.selector);
        vault.sellToUsdg(USDG_ADDR, 1, 0);
    }

    function test_sell_cannotExceedPrincipal() public {
        vm.prank(operator);
        vm.expectRevert(StockVault.RotateExceedsPrincipal.selector);
        vault.sellToUsdg(TSLA_ADDR, AMT + 1, 0);
    }

    function test_sell_cannotExceedPrincipalAcrossSales() public {
        _rotate(4e18);
        vm.prank(operator);
        vm.expectRevert(StockVault.RotateExceedsPrincipal.selector);
        vault.sellToUsdg(TSLA_ADDR, 6e18 + 1, 0);
    }

    function test_sell_revertsWhenMinOutTooHigh() public {
        vm.prank(operator);
        vm.expectPartialRevert(SwapHelper.TooLittleReceived.selector);
        vault.sellToUsdg(TSLA_ADDR, 4e18, 2_000e6); // 4 TSLA is worth about 1,000 USDG
    }

    function test_sell_hugeSaleBlockedByPriceGuard() public {
        // dumping all 10 TSLA would push the pool far from the oracle
        vm.prank(operator);
        vm.expectPartialRevert(CustomRevert.WrappedError.selector);
        vault.sellToUsdg(TSLA_ADDR, AMT, 0);
    }

    function test_sell_blockedByStaleOracle() public {
        feed.setUpdatedAt(block.timestamp - MAX_AGE - 1);
        vm.prank(operator);
        vm.expectPartialRevert(CustomRevert.WrappedError.selector);
        vault.sellToUsdg(TSLA_ADDR, 1e18, 0);
    }

    function test_sell_blockedWhenOracleFarFromPool() public {
        feed.setPrice(_oracle() * 105 / 100);
        vm.prank(operator);
        vm.expectPartialRevert(CustomRevert.WrappedError.selector);
        vault.sellToUsdg(TSLA_ADDR, 1e18, 0);
    }

    // ---------- parkUsdg / unparkUsdg ----------

    function test_park_movesIdleUsdgIntoVault() public {
        uint256 got = _rotate(4e18);

        vm.expectEmit(true, false, false, false, address(vault));
        emit StockVault.Parked(TSLA_ADDR, 0, 0);
        _park(got);

        assertEq(vault.usdgIdle(TSLA_ADDR), 0);
        assertGt(vault.parkedShares(TSLA_ADDR), 0);
        assertEq(usdg.balanceOf(address(vault)), 0);
        assertEq(usdg.balanceOf(address(morpho)), got);

        (uint256 stockRotated, uint256 idle, uint256 shares, uint256 parkedAssets) = vault.rotation(TSLA_ADDR);
        assertEq(stockRotated, 4e18);
        assertEq(idle, 0);
        assertEq(shares, vault.parkedShares(TSLA_ADDR));
        assertApproxEqAbs(parkedAssets, got, 1);
    }

    function test_park_canPark_inParts() public {
        uint256 got = _rotate(4e18);
        _park(got / 2);
        assertEq(vault.usdgIdle(TSLA_ADDR), got - got / 2);
        _park(got - got / 2);
        assertEq(vault.usdgIdle(TSLA_ADDR), 0);
    }

    function test_park_revertsAboveIdle() public {
        uint256 got = _rotate(4e18);
        vm.prank(operator);
        vm.expectRevert(StockVault.InsufficientUsdg.selector);
        vault.parkUsdg(TSLA_ADDR, got + 1);
    }

    function test_park_revertsOnZeroAndBadToken() public {
        vm.startPrank(operator);
        vm.expectRevert(StockVault.ZeroAmount.selector);
        vault.parkUsdg(TSLA_ADDR, 0);
        vm.expectRevert(StockVault.TokenNotAllowed.selector);
        vault.parkUsdg(USDG_ADDR, 1);
        vm.stopPrank();
    }

    function test_unpark_returnsUsdgWithoutYield() public {
        uint256 got = _rotate(4e18);
        _park(got);

        vm.expectEmit(true, false, false, false, address(vault));
        emit StockVault.Unparked(TSLA_ADDR, 0, 0);
        _unparkAll();

        assertEq(vault.parkedShares(TSLA_ADDR), 0);
        assertApproxEqAbs(vault.usdgIdle(TSLA_ADDR), got, 1);
        assertEq(usdg.balanceOf(address(vault)), vault.usdgIdle(TSLA_ADDR));
    }

    function test_unpark_includesSimulatedYield() public {
        uint256 got = _rotate(4e18);
        _park(got);

        usdg.mint(address(morpho), 20e6); // lending yield: tokens land in the USDG vault
        (,,, uint256 parkedAssets) = vault.rotation(TSLA_ADDR);
        assertApproxEqAbs(parkedAssets, got + 20e6, 2);

        _unparkAll();
        assertApproxEqAbs(vault.usdgIdle(TSLA_ADDR), got + 20e6, 2);
    }

    function test_unpark_revertsAboveParkedShares() public {
        uint256 got = _rotate(4e18);
        _park(got);
        uint256 shares = vault.parkedShares(TSLA_ADDR);

        vm.prank(operator);
        vm.expectRevert(StockVault.InsufficientShares.selector);
        vault.unparkUsdg(TSLA_ADDR, shares + 1);
    }

    function test_unpark_revertsOnZeroAndBadToken() public {
        vm.startPrank(operator);
        vm.expectRevert(StockVault.ZeroAmount.selector);
        vault.unparkUsdg(TSLA_ADDR, 0);
        vm.expectRevert(StockVault.TokenNotAllowed.selector);
        vault.unparkUsdg(USDG_ADDR, 1);
        vm.stopPrank();
    }

    // ---------- buyBackStock ----------

    function test_buyBack_partialRestore() public {
        uint256 got = _rotate(4e18);
        uint256 stockBefore = tsla.balanceOf(address(vault));

        vm.expectEmit(true, false, false, false, address(vault));
        emit StockVault.BoughtBack(TSLA_ADDR, 0, 0, 0);
        _buyBack(got, 3.9e18);

        assertEq(vault.rotatedStock(TSLA_ADDR), 4e18 - 3.9e18);
        assertEq(vault.usdgIdle(TSLA_ADDR), 0);
        assertGe(tsla.balanceOf(address(vault)) - stockBefore, 3.9e18);
        assertEq(usdg.allowance(address(vault), address(helper)), 0);
        _assertSolvent();
    }

    function test_buyBack_cannotRestoreFullPrincipalWithoutYield() public {
        // a round trip costs fees, so buying back all 4 TSLA with the sale proceeds falls short
        uint256 got = _rotate(4e18);
        vm.prank(operator);
        vm.expectPartialRevert(SwapHelper.TooLittleReceived.selector);
        vault.buyBackStock(TSLA_ADDR, got, 4e18);
    }

    function test_buyBack_revertsAboveIdleUsdg() public {
        uint256 got = _rotate(4e18);
        vm.prank(operator);
        vm.expectRevert(StockVault.InsufficientUsdg.selector);
        vault.buyBackStock(TSLA_ADDR, got + 1, 1e18);
    }

    function test_buyBack_cannotRestoreMoreThanRotated() public {
        uint256 got = _rotate(4e18);
        vm.prank(operator);
        vm.expectRevert(StockVault.RestoreExceedsRotated.selector);
        vault.buyBackStock(TSLA_ADDR, got, 5e18);
    }

    function test_buyBack_revertsOnZeroAndBadToken() public {
        uint256 got = _rotate(4e18);
        vm.startPrank(operator);
        vm.expectRevert(StockVault.ZeroAmount.selector);
        vault.buyBackStock(TSLA_ADDR, 0, 1e18);
        vm.expectRevert(StockVault.ZeroAmount.selector);
        vault.buyBackStock(TSLA_ADDR, got, 0);
        vm.expectRevert(StockVault.TokenNotAllowed.selector);
        vault.buyBackStock(USDG_ADDR, 1, 1);
        vm.stopPrank();
    }

    function test_buyBack_aboveHookCap_reverts() public {
        uint256 got = _rotate(4e18);
        _park(got);
        usdg.mint(address(morpho), 100e6);
        _unparkAll(); // idle is now above the hook's 1,000 USDG buy cap

        vm.prank(operator);
        vm.expectPartialRevert(CustomRevert.WrappedError.selector);
        vault.buyBackStock(TSLA_ADDR, 1_001e6, 1);
    }

    function test_buyBack_blockedByStaleOracle() public {
        uint256 got = _rotate(4e18);
        feed.setUpdatedAt(block.timestamp - MAX_AGE - 1);
        vm.prank(operator);
        vm.expectPartialRevert(CustomRevert.WrappedError.selector);
        vault.buyBackStock(TSLA_ADDR, got, 1e18);
    }

    // ---------- withdrawals while rotated ----------

    function test_withdraw_limitedToStockStillInVault() public {
        _rotate(4e18);

        vm.prank(alice);
        vm.expectRevert(StockVault.FundsRotated.selector);
        vault.withdraw(TSLA_ADDR, 6e18 + 1);

        vm.prank(alice);
        vault.withdraw(TSLA_ADDR, 6e18); // exactly the idle part
        assertEq(vault.balanceOf(alice, TSLA_ADDR), 4e18);
    }

    function test_withdraw_afterPartialBuyBack() public {
        uint256 got = _rotate(4e18);
        _buyBack(got, 3.9e18); // 0.1 TSLA still rotated

        vm.prank(alice);
        vm.expectRevert(StockVault.FundsRotated.selector);
        vault.withdraw(TSLA_ADDR, AMT);

        vm.prank(alice);
        vault.withdraw(TSLA_ADDR, AMT - 0.1e18);
        assertEq(vault.balanceOf(alice, TSLA_ADDR), 0.1e18);
    }

    // ---------- the full cycle ----------

    /// @dev sell 2 TSLA, park the USDG, add simulated yield, take it out, buy the stock back
    function _fullCycle() internal returns (uint256 got) {
        got = _rotate(2e18);
        _park(got);
        usdg.mint(address(morpho), 20e6);
        _unparkAll();

        uint256 idle = vault.usdgIdle(TSLA_ADDR);
        assertApproxEqAbs(idle, got + 20e6, 2);
        _buyBack(idle, 2e18);
    }

    function test_fullCycle_restoresPrincipalAndCreatesSurplus() public {
        _fullCycle();

        assertEq(vault.rotatedStock(TSLA_ADDR), 0);
        assertEq(vault.usdgIdle(TSLA_ADDR), 0);
        assertEq(vault.parkedShares(TSLA_ADDR), 0);
        assertGt(vault.surplus(TSLA_ADDR), 0); // cheaper re-entry plus yield came back as extra stock
        assertGe(tsla.balanceOf(address(vault)), vault.totalBalance(TSLA_ADDR));
        _assertSolvent();
    }

    function test_fullCycle_userCanWithdrawEverything() public {
        _fullCycle();
        vm.prank(alice);
        vault.withdraw(TSLA_ADDR, AMT);
        assertEq(vault.balanceOf(alice, TSLA_ADDR), 0);
    }

    function test_fullCycle_surplusPaidOutAsYield() public {
        _fullCycle();
        uint256 extra = vault.surplus(TSLA_ADDR);

        vm.startPrank(operator);
        vault.recognizeYield(TSLA_ADDR, extra);
        vault.creditYield(alice, TSLA_ADDR, extra);
        vm.stopPrank();

        uint256 before = tsla.balanceOf(alice);
        vm.startPrank(alice);
        vault.claimYield(TSLA_ADDR);
        vault.withdraw(TSLA_ADDR, AMT);
        vm.stopPrank();

        assertEq(tsla.balanceOf(alice), before + extra + AMT);
        assertEq(tsla.balanceOf(address(vault)), 0); // principal and yield both fully paid out
    }

    // ---------- fuzz ----------

    function testFuzz_sellParkUnpark_conservesUsdg(uint256 stock) public {
        stock = bound(stock, 1e16, 4e18);

        uint256 got = _rotate(stock);
        assertEq(vault.usdgIdle(TSLA_ADDR), got);

        _park(got);
        _unparkAll();

        assertApproxEqAbs(vault.usdgIdle(TSLA_ADDR), got, 1);
        assertEq(usdg.balanceOf(address(vault)), vault.usdgIdle(TSLA_ADDR));
        assertEq(vault.rotatedStock(TSLA_ADDR), stock);
        _assertSolvent();
    }

    function testFuzz_sellThenPartialBuyBack_staysSolvent(uint256 stock) public {
        stock = bound(stock, 1e17, 4e18);

        uint256 got = _rotate(stock);
        uint256 restore = stock * 95 / 100; // a 5% haircut covers the round-trip fees
        _buyBack(got, restore);

        assertEq(vault.rotatedStock(TSLA_ADDR), stock - restore);
        _assertSolvent();
    }
}