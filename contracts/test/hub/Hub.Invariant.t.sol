// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {HubBase} from "./HubBase.sol";
import {HubHandler} from "./handlers/HubHandler.sol";

/// @notice Properties that must hold after any sequence of valid hub actions.
contract HubInvariantTest is HubBase {
    HubHandler internal handler;

    function setUp() public override {
        super.setUp();
        handler = new HubHandler(hub, usdc, core, operator);
        targetContract(address(handler));
    }

    /// The hub always holds the USDC it owes: undeployed principal plus the yield reserve.
    function invariant_hubIsSolvent() public view {
        uint256 mustHold = (hub.totalHubPrincipal() - hub.deployedToCore()) + hub.yieldReserve();
        assertGe(usdc.balanceOf(address(hub)), mustHold);
    }

    /// Per-user principals always add up to the hub total.
    function invariant_principalSumMatchesTotal() public view {
        uint256 sum;
        for (uint256 i; i < handler.actorsLength(); i++) {
            sum += hub.hubPrincipal(handler.actors(i));
        }
        assertEq(sum, hub.totalHubPrincipal());
    }

    /// Credited-but-unclaimed yield is always backed by the funded reserve.
    function invariant_creditedYieldNeverExceedsReserve() public view {
        assertLe(hub.totalYieldOwed(), hub.yieldReserve());
    }

    /// Per-user yield owed always adds up to the hub total.
    function invariant_yieldOwedSumMatchesTotal() public view {
        uint256 sum;
        for (uint256 i; i < handler.actorsLength(); i++) {
            sum += hub.yieldOwed(handler.actors(i));
        }
        assertEq(sum, hub.totalYieldOwed());
    }

    /// Funds sent to HyperCore can never exceed what users have deposited.
    function invariant_deployedNeverExceedsPrincipal() public view {
        assertLe(hub.deployedToCore(), hub.totalHubPrincipal());
    }
}