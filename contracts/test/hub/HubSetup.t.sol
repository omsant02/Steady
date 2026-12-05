// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {HubBase} from "./HubBase.sol";

/// @notice Checks that the shared test base and mocks are wired correctly, so every
///         later hub test starts from a known-good setup.
contract HubSetupTest is HubBase {
    function test_setup_deploysHubWithExpectedConfig() public view {
        assertEq(address(hub.asset()), address(usdc));
        assertEq(address(hub.coreDepositWallet()), address(core));
        assertEq(hub.tradingAccount(), tradingAccount);
        assertEq(hub.treasury(), treasury);
        assertEq(hub.exitFeeBps(), EXIT_FEE_BPS);
        assertEq(hub.operator(), operator);
        assertEq(hub.owner(), owner);
    }

    function test_setup_fundsAndApprovesUsers() public view {
        assertEq(usdc.balanceOf(alice), START_BALANCE);
        assertEq(usdc.balanceOf(bob), START_BALANCE);
        assertEq(usdc.balanceOf(operator), START_BALANCE);
        assertEq(usdc.allowance(alice, address(hub)), type(uint256).max);
    }

    function test_mockUsdc_hasSixDecimals() public view {
        assertEq(usdc.decimals(), 6);
    }

    function test_mockCore_pullsUsdcAndCanReturnIt() public {
        usdc.mint(address(this), 100e6);
        usdc.approve(address(core), 100e6);

        core.depositFor(tradingAccount, 100e6, 0);
        assertEq(core.credited(tradingAccount), 100e6);
        assertEq(usdc.balanceOf(address(core)), 100e6);

        core.returnTo(alice, 40e6);
        assertEq(usdc.balanceOf(alice), START_BALANCE + 40e6);
    }
}