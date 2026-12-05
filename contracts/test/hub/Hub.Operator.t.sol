// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {SteadyHub} from "../../src/hub/SteadyHub.sol";
import {HubBase} from "./HubBase.sol";

/// @notice Operator-facing hub flows: access control, HyperCore deployment and return,
///         yield funding and crediting, Robinhood-side records, APY and pending yield.
contract HubOperatorTest is HubBase {
    SteadyHub.RiskTier internal constant BALANCED = SteadyHub.RiskTier.Balanced;

    // ───────────── access control ─────────────

    function test_operatorFunctions_revertForOthers() public {
        vm.startPrank(alice);

        vm.expectRevert(SteadyHub.NotOperator.selector);
        hub.fundYield(1e6);

        vm.expectRevert(SteadyHub.NotOperator.selector);
        hub.deployToCore(1e6);

        vm.expectRevert(SteadyHub.NotOperator.selector);
        hub.recordRHDeposit(alice, 1e6, BALANCED);

        vm.expectRevert(SteadyHub.NotOperator.selector);
        hub.setTierApy(BALANCED, 500);

        vm.expectRevert(SteadyHub.NotOperator.selector);
        hub.updateYield(alice, 0, 1e6);

        vm.stopPrank();
    }

    function test_setOperator_onlyOwner() public {
        vm.expectRevert();
        vm.prank(alice);
        hub.setOperator(alice);

        vm.prank(owner);
        hub.setOperator(bob);
        assertEq(hub.operator(), bob);
    }

    // ───────────── HyperCore deployment ─────────────

    function test_deployToCore_movesFundsToTradingAccount() public {
        _deposit(alice, 1_000e6, BALANCED);

        vm.prank(operator);
        hub.deployToCore(600e6);

        assertEq(hub.deployedToCore(), 600e6);
        assertEq(core.credited(tradingAccount), 600e6);
        assertEq(usdc.balanceOf(address(hub)), 400e6);
    }

    function test_deployToCore_exceedingPrincipal_reverts() public {
        _deposit(alice, 1_000e6, BALANCED);

        vm.expectRevert(SteadyHub.DeployExceedsPrincipal.selector);
        vm.prank(operator);
        hub.deployToCore(1_001e6);
    }

    function test_withdraw_whileDeployed_onlyUndeployedPartPays() public {
        _deposit(alice, 1_000e6, BALANCED);
        vm.prank(operator);
        hub.deployToCore(600e6);

        vm.expectRevert(SteadyHub.FundsDeployed.selector);
        vm.prank(alice);
        hub.withdraw(500e6);

        vm.prank(alice);
        hub.withdraw(400e6); // exactly what is still in the hub

        // deposited 1_000e6, got 400e6 back, 600e6 is still on HyperCore
        assertEq(usdc.balanceOf(alice), START_BALANCE - 600e6);
    }

    function test_acknowledgeCoreReturn_needsTheUsdcToHaveArrived() public {
        _deposit(alice, 1_000e6, BALANCED);
        vm.prank(operator);
        hub.deployToCore(600e6);

        vm.expectRevert(SteadyHub.ReturnNotReceived.selector);
        vm.prank(operator);
        hub.acknowledgeCoreReturn(600e6);

        core.returnTo(address(hub), 600e6);
        vm.prank(operator);
        hub.acknowledgeCoreReturn(600e6);

        assertEq(hub.deployedToCore(), 0);
    }

    function test_acknowledgeCoreReturn_cannotExceedDeployed() public {
        _deposit(alice, 1_000e6, BALANCED);
        vm.prank(operator);
        hub.deployToCore(100e6);

        vm.expectRevert(SteadyHub.ReturnExceedsDeployed.selector);
        vm.prank(operator);
        hub.acknowledgeCoreReturn(101e6);
    }

    // ───────────── yield ─────────────

    function test_yield_fundCreditAndClaim() public {
        _deposit(alice, 1_000e6, BALANCED);

        vm.startPrank(operator);
        hub.fundYield(50e6);
        hub.updateYield(alice, 0, 30e6);
        vm.stopPrank();

        SteadyHub.Position memory p = hub.getPosition(alice);
        assertEq(p.yieldOwed, 30e6);
        assertEq(p.totalYieldEarned, 30e6);

        uint256 before = usdc.balanceOf(alice);
        vm.prank(alice);
        hub.claimYield();

        assertEq(usdc.balanceOf(alice), before + 30e6);
        assertEq(hub.getPosition(alice).yieldOwed, 0);
        assertEq(hub.yieldReserve(), 20e6); // funded but not yet credited
    }

    function test_updateYield_beyondFundedAmount_reverts() public {
        _deposit(alice, 1_000e6, BALANCED);
        vm.startPrank(operator);
        hub.fundYield(10e6);

        vm.expectRevert(SteadyHub.YieldNotFunded.selector);
        hub.updateYield(alice, 0, 11e6);
        vm.stopPrank();
    }

    function test_updateYield_invalidIndex_reverts() public {
        vm.startPrank(operator);
        hub.fundYield(10e6);

        vm.expectRevert(SteadyHub.InvalidIndex.selector);
        hub.updateYield(alice, 0, 1e6);
        vm.stopPrank();
    }

    function test_claimYield_nothingOwed_reverts() public {
        vm.expectRevert(SteadyHub.NothingToClaim.selector);
        vm.prank(alice);
        hub.claimYield();
    }

    function test_withdraw_cannotTouchTheYieldReserve() public {
        _deposit(alice, 1_000e6, BALANCED);
        vm.prank(operator);
        hub.fundYield(50e6);

        // hub holds 1_050e6, of which 50e6 is reserved for yield; principal is still fully payable
        vm.prank(alice);
        hub.withdraw(1_000e6);
        assertEq(usdc.balanceOf(address(hub)), 50e6);
    }

    // ───────────── estimated yield ─────────────

    function test_pendingYield_followsTierApyOverTime() public {
        vm.prank(operator);
        hub.setTierApy(BALANCED, 1_000); // 10%
        _deposit(alice, 1_000e6, BALANCED);

        vm.warp(block.timestamp + 365 days);

        assertEq(hub.getPosition(alice).pendingYield, 100e6);
    }

    function test_setTierApy_aboveCap_reverts() public {
        vm.expectRevert(SteadyHub.ApyTooHigh.selector);
        vm.prank(operator);
        hub.setTierApy(BALANCED, 10_001);
    }

    // ───────────── Robinhood-side records ─────────────

    function test_recordRH_depositAndWithdrawal() public {
        vm.prank(operator);
        hub.recordRHDeposit(alice, 500e6, BALANCED);

        SteadyHub.Position memory p = hub.getPosition(alice);
        assertEq(p.rhPrincipal, 500e6);
        assertEq(p.hubPrincipal, 0);
        assertEq(uint8(hub.getDeposits(alice)[0].rec.side), uint8(SteadyHub.Side.Robinhood));
        assertEq(usdc.balanceOf(address(hub)), 0); // nothing moved on this chain

        vm.prank(operator);
        hub.recordRHWithdrawal(alice, 200e6);
        assertEq(hub.getPosition(alice).rhPrincipal, 300e6);
    }

    function test_recordRHWithdrawal_moreThanRecorded_reverts() public {
        vm.startPrank(operator);
        hub.recordRHDeposit(alice, 100e6, BALANCED);

        vm.expectRevert(SteadyHub.InsufficientPrincipal.selector);
        hub.recordRHWithdrawal(alice, 101e6);
        vm.stopPrank();
    }

    function test_hubWithdraw_ignoresRobinhoodRecords() public {
        _deposit(alice, 100e6, BALANCED);
        vm.prank(operator);
        hub.recordRHDeposit(alice, 500e6, BALANCED);

        vm.expectRevert(SteadyHub.InsufficientPrincipal.selector);
        vm.prank(alice);
        hub.withdraw(101e6); // only 100e6 sits on the hub side
    }
}