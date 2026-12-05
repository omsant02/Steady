// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {Test} from "forge-std/Test.sol";
import {SteadyHub} from "../../../src/hub/SteadyHub.sol";
import {MockERC20} from "../../mocks/MockERC20.sol";
import {MockCoreDepositWallet} from "../../mocks/MockCoreDepositWallet.sol";

/// @notice Drives the hub with random but valid actions for the invariant tests.
///         Every function bounds its inputs so that it does not revert.
contract HubHandler is Test {
    SteadyHub public immutable hub;
    MockERC20 public immutable usdc;
    MockCoreDepositWallet public immutable core;
    address public immutable operator;

    address[] public actors;

    constructor(SteadyHub hub_, MockERC20 usdc_, MockCoreDepositWallet core_, address operator_) {
        hub = hub_;
        usdc = usdc_;
        core = core_;
        operator = operator_;

        for (uint256 i; i < 3; i++) {
            actors.push(makeAddr(string.concat("actor", vm.toString(i))));
        }
    }

    function actorsLength() external view returns (uint256) {
        return actors.length;
    }

    // ───────────── user actions ─────────────

    function deposit(uint256 actorSeed, uint256 amount, uint256 tierSeed) external {
        address user = _actor(actorSeed);
        amount = bound(amount, 1, 1_000e6);

        usdc.mint(user, amount);
        vm.startPrank(user);
        usdc.approve(address(hub), amount);
        hub.deposit(amount, SteadyHub.RiskTier(bound(tierSeed, 0, 2)));
        vm.stopPrank();
    }

    function withdraw(uint256 actorSeed, uint256 amount) external {
        address user = _actor(actorSeed);
        uint256 max = _min(hub.hubPrincipal(user), _withdrawable());
        if (max == 0) return;

        vm.prank(user);
        hub.withdraw(bound(amount, 1, max));
    }

    function setGoal(uint256 actorSeed, uint256 daysAhead) external {
        address user = _actor(actorSeed);
        uint64 date = uint64(block.timestamp + bound(daysAhead, 1, 365) * 1 days);
        if (date < hub.goalDate(user)) return;

        vm.prank(user);
        hub.setGoal(date);
    }

    function claimYield(uint256 actorSeed) external {
        address user = _actor(actorSeed);
        if (hub.yieldOwed(user) == 0) return;

        vm.prank(user);
        hub.claimYield();
    }

    // ───────────── operator actions ─────────────

    function deployToCore(uint256 amount) external {
        uint256 room = hub.totalHubPrincipal() - hub.deployedToCore();
        if (room == 0) return;

        vm.prank(operator);
        hub.deployToCore(bound(amount, 1, room));
    }

    function returnFromCore(uint256 amount) external {
        uint256 deployed = hub.deployedToCore();
        if (deployed == 0) return;
        amount = bound(amount, 1, deployed);

        core.returnTo(address(hub), amount);
        vm.prank(operator);
        hub.acknowledgeCoreReturn(amount);
    }

    function fundYield(uint256 amount) external {
        amount = bound(amount, 1, 500e6);

        usdc.mint(operator, amount);
        vm.startPrank(operator);
        usdc.approve(address(hub), amount);
        hub.fundYield(amount);
        vm.stopPrank();
    }

    function creditYield(uint256 actorSeed, uint256 amount) external {
        address user = _actor(actorSeed);
        if (hub.getDeposits(user).length == 0) return;
        uint256 room = hub.yieldReserve() - hub.totalYieldOwed();
        if (room == 0) return;

        vm.prank(operator);
        hub.updateYield(user, 0, bound(amount, 1, room));
    }

    function passTime(uint256 seconds_) external {
        vm.warp(block.timestamp + bound(seconds_, 1, 30 days));
    }

    // ───────────── helpers ─────────────

    function _actor(uint256 seed) internal view returns (address) {
        return actors[seed % actors.length];
    }

    /// @dev Mirrors the hub's own rule for how much principal can leave right now.
    function _withdrawable() internal view returns (uint256) {
        uint256 bal = usdc.balanceOf(address(hub));
        uint256 reserve = hub.yieldReserve();
        uint256 free = bal > reserve ? bal - reserve : 0;
        return _min(free, hub.totalHubPrincipal() - hub.deployedToCore());
    }

    function _min(uint256 a, uint256 b) internal pure returns (uint256) {
        return a < b ? a : b;
    }
}