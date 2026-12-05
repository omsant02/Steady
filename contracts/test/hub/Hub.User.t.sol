// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {SteadyHub} from "../../src/hub/SteadyHub.sol";
import {HubBase} from "./HubBase.sol";

/// @notice User-facing hub flows: deposit, withdraw, goal date and exit fee, SIP, tier change.
contract HubUserTest is HubBase {
    SteadyHub.RiskTier internal constant CONSERVATIVE = SteadyHub.RiskTier.Conservative;
    SteadyHub.RiskTier internal constant BALANCED = SteadyHub.RiskTier.Balanced;
    SteadyHub.RiskTier internal constant AGGRESSIVE = SteadyHub.RiskTier.Aggressive;

    // ───────────── deposit ─────────────

    function test_deposit_recordsPositionAndPullsUsdc() public {
        _deposit(alice, 1_000e6, BALANCED);

        SteadyHub.Position memory p = hub.getPosition(alice);
        assertEq(p.hubPrincipal, 1_000e6);
        assertEq(hub.totalHubPrincipal(), 1_000e6);
        assertEq(usdc.balanceOf(address(hub)), 1_000e6);
        assertEq(usdc.balanceOf(alice), START_BALANCE - 1_000e6);
    }

    function test_deposit_zeroAmount_reverts() public {
        vm.expectRevert(SteadyHub.ZeroAmount.selector);
        vm.prank(alice);
        hub.deposit(0, BALANCED);
    }

    function test_deposit_keepsFullHistory() public {
        _deposit(alice, 300e6, CONSERVATIVE);
        _deposit(alice, 200e6, AGGRESSIVE);

        SteadyHub.DepositView[] memory list = hub.getDeposits(alice);
        assertEq(list.length, 2);
        assertEq(list[0].rec.amount, 300e6);
        assertEq(uint8(list[1].rec.tier), uint8(AGGRESSIVE));
    }

    // ───────────── withdraw and exit fee ─────────────

    function test_withdraw_noGoal_noFee() public {
        _deposit(alice, 1_000e6, BALANCED);

        vm.prank(alice);
        hub.withdraw(400e6);

        assertEq(usdc.balanceOf(alice), START_BALANCE - 600e6);
        assertEq(usdc.balanceOf(treasury), 0);
        assertEq(hub.hubPrincipal(alice), 600e6);
    }

    function test_withdraw_beforeGoal_chargesExitFee() public {
        _deposit(alice, 1_000e6, BALANCED);
        vm.prank(alice);
        hub.setGoal(uint64(block.timestamp + 30 days));

        vm.prank(alice);
        hub.withdraw(1_000e6);

        // 1% of 1_000e6 = 10e6 goes to the treasury, the user gets the rest
        assertEq(usdc.balanceOf(treasury), 10e6);
        assertEq(usdc.balanceOf(alice), START_BALANCE - 10e6);
        assertEq(usdc.balanceOf(address(hub)), 0);
    }

    function test_withdraw_afterGoal_noFee() public {
        _deposit(alice, 1_000e6, BALANCED);
        vm.prank(alice);
        hub.setGoal(uint64(block.timestamp + 30 days));

        vm.warp(block.timestamp + 31 days);
        vm.prank(alice);
        hub.withdraw(1_000e6);

        assertEq(usdc.balanceOf(treasury), 0);
        assertEq(usdc.balanceOf(alice), START_BALANCE);
    }

    function test_withdraw_moreThanPrincipal_reverts() public {
        _deposit(alice, 100e6, BALANCED);

        vm.expectRevert(SteadyHub.InsufficientPrincipal.selector);
        vm.prank(alice);
        hub.withdraw(101e6);
    }

    function test_withdraw_cannotTakeAnotherUsersFunds() public {
        _deposit(alice, 500e6, BALANCED);
        _deposit(bob, 500e6, BALANCED);

        vm.expectRevert(SteadyHub.InsufficientPrincipal.selector);
        vm.prank(bob);
        hub.withdraw(501e6);
    }

    function test_withdraw_consumesOldestDepositFirst() public {
        _deposit(alice, 300e6, BALANCED);
        _deposit(alice, 200e6, BALANCED);

        vm.prank(alice);
        hub.withdraw(350e6);

        SteadyHub.DepositView[] memory list = hub.getDeposits(alice);
        assertEq(list[0].rec.remaining, 0);
        assertEq(list[1].rec.remaining, 150e6);
    }

    // ───────────── goal date ─────────────

    function test_setGoal_inThePast_reverts() public {
        vm.expectRevert(SteadyHub.GoalInPast.selector);
        vm.prank(alice);
        hub.setGoal(uint64(block.timestamp));
    }

    function test_setGoal_cannotMoveEarlier() public {
        vm.startPrank(alice);
        hub.setGoal(uint64(block.timestamp + 60 days));

        vm.expectRevert(SteadyHub.GoalCannotMoveEarlier.selector);
        hub.setGoal(uint64(block.timestamp + 30 days));
        vm.stopPrank();
    }

    function test_setGoal_canMoveLater() public {
        vm.startPrank(alice);
        hub.setGoal(uint64(block.timestamp + 30 days));
        hub.setGoal(uint64(block.timestamp + 60 days));
        vm.stopPrank();

        assertEq(hub.goalDate(alice), uint64(block.timestamp + 60 days));
    }

    // ───────────── exitAll ─────────────

    function test_exitAll_returnsPrincipalAndCancelsSip() public {
        _deposit(alice, 1_000e6, BALANCED);
        vm.startPrank(alice);
        hub.setSip(100e6, 3_600, BALANCED);
        hub.exitAll();
        vm.stopPrank();

        assertEq(usdc.balanceOf(alice), START_BALANCE);
        assertEq(hub.hubPrincipal(alice), 0);
        (,,,, bool active) = hub.sips(alice);
        assertFalse(active);
    }

    function test_exitAll_nothingToExit_reverts() public {
        vm.expectRevert(SteadyHub.ZeroAmount.selector);
        vm.prank(alice);
        hub.exitAll();
    }

    // ───────────── SIP ─────────────

    function test_sip_triggerPullsConfiguredAmountWhenDue() public {
        vm.prank(alice);
        hub.setSip(100e6, 3_600, BALANCED);

        vm.warp(block.timestamp + 3_600);
        hub.triggerSIP(alice); // anyone can trigger

        assertEq(hub.hubPrincipal(alice), 100e6);
        SteadyHub.DepositView[] memory list = hub.getDeposits(alice);
        assertTrue(list[0].rec.isSip);
    }

    function test_sip_triggerBeforeDue_reverts() public {
        vm.prank(alice);
        hub.setSip(100e6, 3_600, BALANCED);

        vm.expectRevert(SteadyHub.SipNotDue.selector);
        hub.triggerSIP(alice);
    }

    function test_sip_cannotRunTwiceInOneInterval() public {
        vm.prank(alice);
        hub.setSip(100e6, 3_600, BALANCED);
        vm.warp(block.timestamp + 3_600);
        hub.triggerSIP(alice);

        vm.expectRevert(SteadyHub.SipNotDue.selector);
        hub.triggerSIP(alice);
    }

    function test_sip_cancelled_cannotTrigger() public {
        vm.startPrank(alice);
        hub.setSip(100e6, 3_600, BALANCED);
        hub.cancelSip();
        vm.stopPrank();

        vm.warp(block.timestamp + 3_600);
        vm.expectRevert(SteadyHub.SipInactive.selector);
        hub.triggerSIP(alice);
    }

    function test_sip_intervalTooShort_reverts() public {
        vm.expectRevert(SteadyHub.SipIntervalTooShort.selector);
        vm.prank(alice);
        hub.setSip(100e6, 59, BALANCED);
    }

    function test_sip_zeroAmount_reverts() public {
        vm.expectRevert(SteadyHub.ZeroAmount.selector);
        vm.prank(alice);
        hub.setSip(0, 3_600, BALANCED);
    }

    // ───────────── risk tier ─────────────

    function test_updateRiskTier_movesLiveDepositsAndSip() public {
        _deposit(alice, 500e6, CONSERVATIVE);
        vm.startPrank(alice);
        hub.setSip(100e6, 3_600, CONSERVATIVE);
        hub.updateRiskTier(AGGRESSIVE);
        vm.stopPrank();

        SteadyHub.DepositView[] memory list = hub.getDeposits(alice);
        assertEq(uint8(list[0].rec.tier), uint8(AGGRESSIVE));
        (,,, SteadyHub.RiskTier sipTier,) = hub.sips(alice);
        assertEq(uint8(sipTier), uint8(AGGRESSIVE));
    }
}