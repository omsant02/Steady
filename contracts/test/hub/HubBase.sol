// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {Test} from "forge-std/Test.sol";
import {SteadyHub} from "../../src/hub/SteadyHub.sol";
import {MockERC20} from "../mocks/MockERC20.sol";
import {MockCoreDepositWallet} from "../mocks/MockCoreDepositWallet.sol";

/// @notice Shared setup for the hub tests: one hub, a mock USDC, a mock CoreDepositWallet and
///         three funded accounts that have approved the hub.
abstract contract HubBase is Test {
    uint256 internal constant EXIT_FEE_BPS = 100; // 1%
    uint256 internal constant START_BALANCE = 10_000e6;

    MockERC20 internal usdc;
    MockCoreDepositWallet internal core;
    SteadyHub internal hub;

    address internal owner = makeAddr("owner");
    address internal operator = makeAddr("operator");
    address internal treasury = makeAddr("treasury");
    address internal tradingAccount = makeAddr("tradingAccount");
    address internal alice = makeAddr("alice");
    address internal bob = makeAddr("bob");

    function setUp() public virtual {
        usdc = new MockERC20("USD Coin", "USDC", 6);
        core = new MockCoreDepositWallet(usdc);
        hub = new SteadyHub(
            owner, operator, address(usdc), address(core), tradingAccount, type(uint32).max, treasury, EXIT_FEE_BPS
        );

        address[3] memory funded = [alice, bob, operator];
        for (uint256 i; i < funded.length; i++) {
            usdc.mint(funded[i], START_BALANCE);
            vm.prank(funded[i]);
            usdc.approve(address(hub), type(uint256).max);
        }
    }

    function _deposit(address user, uint256 amount, SteadyHub.RiskTier tier) internal {
        vm.prank(user);
        hub.deposit(amount, tier);
    }
}