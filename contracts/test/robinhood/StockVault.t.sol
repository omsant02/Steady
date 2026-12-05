// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {IHooks} from "@uniswap/v4-core/src/interfaces/IHooks.sol";
import {PoolKey} from "@uniswap/v4-core/src/types/PoolKey.sol";
import {Currency} from "@uniswap/v4-core/src/types/Currency.sol";

import {StockVault} from "../../src/spoke/StockVault.sol";
import {MockMorpho} from "../../src/mocks/MockMorpho.sol";
import {MockERC20} from "../mocks/MockERC20.sol";
import {VaultBase} from "./VaultBase.sol";

/// @notice Custody, access control and yield accounting. Rotation lives in StockVault.Rotation.t.sol.
contract StockVaultTest is VaultBase {
    uint256 internal constant AMT = 10e18;

    // ---------- helpers ----------

    function _deposit(address who, uint256 amount) internal {
        vm.prank(who);
        vault.deposit(TSLA_ADDR, amount, StockVault.RiskTier.Balanced);
    }

    function _deploy(address[] memory toks, PoolKey[] memory keys, address usdgVault_) internal returns (StockVault) {
        return new StockVault(address(this), operator, toks, keys, address(helper), USDG_ADDR, usdgVault_);
    }

    function _one(address t, PoolKey memory k) internal pure returns (address[] memory toks, PoolKey[] memory keys) {
        toks = new address[](1);
        toks[0] = t;
        keys = new PoolKey[](1);
        keys[0] = k;
    }

    function _fund(uint256 amount) internal {
        vm.prank(operator);
        vault.fundYield(TSLA_ADDR, amount);
    }

    function _credit(address user, uint256 amount) internal {
        vm.prank(operator);
        vault.creditYield(user, TSLA_ADDR, amount);
    }

    // ---------- constructor ----------

    function test_constructor_storesConfig() public view {
        assertEq(vault.owner(), address(this));
        assertEq(vault.operator(), operator);
        assertEq(address(vault.swapHelper()), address(helper));
        assertEq(address(vault.usdg()), USDG_ADDR);
        assertEq(address(vault.usdgVault()), address(morpho));

        address[] memory list = vault.tokens();
        assertEq(list.length, 1);
        assertEq(list[0], TSLA_ADDR);
        assertTrue(vault.isAllowed(TSLA_ADDR));
        assertFalse(vault.isAllowed(USDG_ADDR));

        (Currency c0, Currency c1, uint24 fee, int24 spacing, IHooks hooks) = vault.poolKeys(TSLA_ADDR);
        assertEq(Currency.unwrap(c0), USDG_ADDR);
        assertEq(Currency.unwrap(c1), TSLA_ADDR);
        assertEq(fee, POOL_FEE);
        assertEq(spacing, TICK_SPACING);
        assertEq(address(hooks), address(hook));
    }

    function test_constructor_revertsOnZeroOwner() public {
        (address[] memory toks, PoolKey[] memory keys) = _one(TSLA_ADDR, key);
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableInvalidOwner.selector, address(0)));
        new StockVault(address(0), operator, toks, keys, address(helper), USDG_ADDR, address(morpho));
    }

    function test_constructor_revertsOnZeroAddresses() public {
        (address[] memory toks, PoolKey[] memory keys) = _one(TSLA_ADDR, key);

        vm.expectRevert(StockVault.ZeroAddress.selector);
        new StockVault(address(this), address(0), toks, keys, address(helper), USDG_ADDR, address(morpho));

        vm.expectRevert(StockVault.ZeroAddress.selector);
        new StockVault(address(this), operator, toks, keys, address(0), USDG_ADDR, address(morpho));

        vm.expectRevert(StockVault.ZeroAddress.selector);
        new StockVault(address(this), operator, toks, keys, address(helper), address(0), address(morpho));

        vm.expectRevert(StockVault.ZeroAddress.selector);
        new StockVault(address(this), operator, toks, keys, address(helper), USDG_ADDR, address(0));
    }

    function test_constructor_revertsOnZeroToken() public {
        (address[] memory toks, PoolKey[] memory keys) = _one(address(0), key);
        vm.expectRevert(StockVault.ZeroAddress.selector);
        _deploy(toks, keys, address(morpho));
    }

    function test_constructor_revertsOnNoTokens() public {
        vm.expectRevert(StockVault.NoTokens.selector);
        _deploy(new address[](0), new PoolKey[](0), address(morpho));
    }

    function test_constructor_revertsOnLengthMismatch() public {
        address[] memory toks = new address[](1);
        toks[0] = TSLA_ADDR;
        vm.expectRevert(StockVault.LengthMismatch.selector);
        _deploy(toks, new PoolKey[](0), address(morpho));
    }

    function test_constructor_revertsOnVaultAssetMismatch() public {
        MockMorpho wrong = new MockMorpho(IERC20(TSLA_ADDR), "Wrong", "WRONG");
        (address[] memory toks, PoolKey[] memory keys) = _one(TSLA_ADDR, key);
        vm.expectRevert(StockVault.UsdgVaultAssetMismatch.selector);
        _deploy(toks, keys, address(wrong));
    }

    function test_constructor_revertsOnDuplicateToken() public {
        address[] memory toks = new address[](2);
        toks[0] = TSLA_ADDR;
        toks[1] = TSLA_ADDR;
        PoolKey[] memory keys = new PoolKey[](2);
        keys[0] = key;
        keys[1] = key;
        vm.expectRevert(StockVault.DuplicateToken.selector);
        _deploy(toks, keys, address(morpho));
    }

    function test_constructor_revertsWhenTokenIsUsdg() public {
        (address[] memory toks, PoolKey[] memory keys) = _one(USDG_ADDR, key);
        vm.expectRevert(StockVault.TokenIsUsdg.selector);
        _deploy(toks, keys, address(morpho));
    }

    function test_constructor_revertsOnPoolKeyMismatch() public {
        MockERC20 other = new MockERC20("Other", "OTH", 18);
        (address[] memory toks, PoolKey[] memory keys) = _one(address(other), key); // key pairs USDG/TSLA
        vm.expectRevert(StockVault.PoolKeyMismatch.selector);
        _deploy(toks, keys, address(morpho));
    }

    // ---------- deposit ----------

    function test_deposit_updatesBooksAndMovesTokens() public {
        uint256 before = tsla.balanceOf(alice);
        _deposit(alice, AMT);

        assertEq(vault.balanceOf(alice, TSLA_ADDR), AMT);
        assertEq(vault.totalBalance(TSLA_ADDR), AMT);
        assertEq(vault.depositCount(alice), 1);
        assertEq(tsla.balanceOf(alice), before - AMT);
        assertEq(tsla.balanceOf(address(vault)), AMT);
    }

    function test_deposit_emitsEvent() public {
        vm.expectEmit(true, true, false, true, address(vault));
        emit StockVault.Deposited(alice, TSLA_ADDR, AMT, StockVault.RiskTier.Balanced, 0);
        _deposit(alice, AMT);
    }

    function test_deposit_secondDepositGetsNextId() public {
        _deposit(alice, AMT);

        vm.expectEmit(true, true, false, true, address(vault));
        emit StockVault.Deposited(alice, TSLA_ADDR, 3e18, StockVault.RiskTier.Aggressive, 1);
        vm.prank(alice);
        vault.deposit(TSLA_ADDR, 3e18, StockVault.RiskTier.Aggressive);

        assertEq(vault.balanceOf(alice, TSLA_ADDR), AMT + 3e18);
        assertEq(vault.depositCount(alice), 2);
    }

    function test_deposit_poolsAcrossUsers() public {
        _deposit(alice, AMT);
        _deposit(bob, 4e18);

        assertEq(vault.balanceOf(alice, TSLA_ADDR), AMT);
        assertEq(vault.balanceOf(bob, TSLA_ADDR), 4e18);
        assertEq(vault.totalBalance(TSLA_ADDR), AMT + 4e18);
    }

    function test_deposit_revertsOnZero() public {
        vm.prank(alice);
        vm.expectRevert(StockVault.ZeroAmount.selector);
        vault.deposit(TSLA_ADDR, 0, StockVault.RiskTier.Balanced);
    }

    function test_deposit_revertsOnTokenNotAllowed() public {
        vm.prank(alice);
        vm.expectRevert(StockVault.TokenNotAllowed.selector);
        vault.deposit(USDG_ADDR, 1e6, StockVault.RiskTier.Balanced);
    }

    function test_deposit_revertsWithoutBalanceOrApproval() public {
        address carol = makeAddr("carol"); // no TSLA, no approval
        vm.prank(carol);
        vm.expectRevert();
        vault.deposit(TSLA_ADDR, 1e18, StockVault.RiskTier.Balanced);
    }

    // ---------- withdraw ----------

    function test_withdraw_partial() public {
        _deposit(alice, AMT);
        uint256 before = tsla.balanceOf(alice);

        vm.prank(alice);
        vault.withdraw(TSLA_ADDR, 4e18);

        assertEq(vault.balanceOf(alice, TSLA_ADDR), AMT - 4e18);
        assertEq(vault.totalBalance(TSLA_ADDR), AMT - 4e18);
        assertEq(tsla.balanceOf(alice), before + 4e18);
    }

    function test_withdraw_full() public {
        _deposit(alice, AMT);
        vm.prank(alice);
        vault.withdraw(TSLA_ADDR, AMT);

        assertEq(vault.balanceOf(alice, TSLA_ADDR), 0);
        assertEq(vault.totalBalance(TSLA_ADDR), 0);
        assertEq(tsla.balanceOf(address(vault)), 0);
    }

    function test_withdraw_emitsEvent() public {
        _deposit(alice, AMT);
        vm.expectEmit(true, true, false, true, address(vault));
        emit StockVault.Withdrawn(alice, TSLA_ADDR, 4e18);
        vm.prank(alice);
        vault.withdraw(TSLA_ADDR, 4e18);
    }

    function test_withdraw_revertsOnZero() public {
        _deposit(alice, AMT);
        vm.prank(alice);
        vm.expectRevert(StockVault.ZeroAmount.selector);
        vault.withdraw(TSLA_ADDR, 0);
    }

    function test_withdraw_revertsAboveBalance() public {
        _deposit(alice, AMT);
        vm.prank(alice);
        vm.expectRevert(StockVault.InsufficientBalance.selector);
        vault.withdraw(TSLA_ADDR, AMT + 1);
    }

    function test_withdraw_cannotTakeSomeoneElsesDeposit() public {
        _deposit(alice, AMT);
        vm.prank(bob);
        vm.expectRevert(StockVault.InsufficientBalance.selector);
        vault.withdraw(TSLA_ADDR, 1e18);
    }

    function testFuzz_depositThenWithdraw_roundTrips(uint256 amount) public {
        amount = bound(amount, 1, 100e18);
        uint256 before = tsla.balanceOf(alice);

        _deposit(alice, amount);
        vm.prank(alice);
        vault.withdraw(TSLA_ADDR, amount);

        assertEq(tsla.balanceOf(alice), before);
        assertEq(vault.totalBalance(TSLA_ADDR), 0);
    }

    // ---------- views ----------

    function test_getBalances_reflectsHoldingsAndYield() public {
        _deposit(alice, AMT);
        _fund(2e18);
        _credit(alice, 1e18);

        (address[] memory list, uint256[] memory held, uint256[] memory owed, uint256[] memory earned) =
            vault.getBalances(alice);

        assertEq(list.length, 1);
        assertEq(list[0], TSLA_ADDR);
        assertEq(held[0], AMT);
        assertEq(owed[0], 1e18);
        assertEq(earned[0], 1e18);
    }

    // ---------- access control ----------

    function test_operatorFunctions_revertForOthers() public {
        vm.startPrank(alice);

        vm.expectRevert(StockVault.NotOperator.selector);
        vault.sellToUsdg(TSLA_ADDR, 1, 0);

        vm.expectRevert(StockVault.NotOperator.selector);
        vault.parkUsdg(TSLA_ADDR, 1);

        vm.expectRevert(StockVault.NotOperator.selector);
        vault.unparkUsdg(TSLA_ADDR, 1);

        vm.expectRevert(StockVault.NotOperator.selector);
        vault.buyBackStock(TSLA_ADDR, 1, 1);

        vm.expectRevert(StockVault.NotOperator.selector);
        vault.recognizeYield(TSLA_ADDR, 1);

        vm.expectRevert(StockVault.NotOperator.selector);
        vault.fundYield(TSLA_ADDR, 1);

        vm.expectRevert(StockVault.NotOperator.selector);
        vault.creditYield(alice, TSLA_ADDR, 1);

        vm.stopPrank();
    }

    function test_setOperator_onlyOwner() public {
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, alice));
        vault.setOperator(alice);
    }

    function test_setOperator_revertsOnZero() public {
        vm.expectRevert(StockVault.ZeroAddress.selector);
        vault.setOperator(address(0));
    }

    function test_setOperator_swapsRights() public {
        vm.expectEmit(true, false, false, false, address(vault));
        emit StockVault.OperatorSet(bob);
        vault.setOperator(bob);
        assertEq(vault.operator(), bob);

        // old operator is locked out, new one is in
        vm.prank(operator);
        vm.expectRevert(StockVault.NotOperator.selector);
        vault.recognizeYield(TSLA_ADDR, 1);

        tsla.mint(address(vault), 1e18);
        vm.prank(bob);
        vault.recognizeYield(TSLA_ADDR, 1e18);
    }

    function test_operator_cannotTouchUserFunds() public {
        // there is no admin withdraw: the operator has no way to move a user's principal out
        _deposit(alice, AMT);
        vm.prank(operator);
        vm.expectRevert(StockVault.InsufficientBalance.selector);
        vault.withdraw(TSLA_ADDR, 1e18);
    }

    // ---------- yield: fund, credit, claim ----------

    function test_fundYield_addsToReserve() public {
        vm.expectEmit(true, false, false, true, address(vault));
        emit StockVault.YieldFunded(TSLA_ADDR, 2e18);
        _fund(2e18);

        assertEq(vault.yieldReserve(TSLA_ADDR), 2e18);
        assertEq(tsla.balanceOf(address(vault)), 2e18);
    }

    function test_fundYield_revertsOnZero() public {
        vm.prank(operator);
        vm.expectRevert(StockVault.ZeroAmount.selector);
        vault.fundYield(TSLA_ADDR, 0);
    }

    function test_yieldFunctions_revertOnTokenNotAllowed() public {
        vm.startPrank(operator);

        vm.expectRevert(StockVault.TokenNotAllowed.selector);
        vault.fundYield(USDG_ADDR, 1);

        vm.expectRevert(StockVault.TokenNotAllowed.selector);
        vault.creditYield(alice, USDG_ADDR, 1);

        vm.expectRevert(StockVault.TokenNotAllowed.selector);
        vault.recognizeYield(USDG_ADDR, 1);

        vm.stopPrank();
    }

    function test_creditYield_recordsForUser() public {
        _fund(2e18);

        vm.expectEmit(true, true, false, true, address(vault));
        emit StockVault.YieldCredited(alice, TSLA_ADDR, 1e18);
        _credit(alice, 1e18);

        assertEq(vault.yieldOwed(alice, TSLA_ADDR), 1e18);
        assertEq(vault.totalYieldOwed(TSLA_ADDR), 1e18);
        assertEq(vault.totalYieldEarned(alice, TSLA_ADDR), 1e18);
    }

    function test_creditYield_revertsAboveReserve() public {
        _fund(1e18);
        vm.prank(operator);
        vm.expectRevert(StockVault.YieldNotFunded.selector);
        vault.creditYield(alice, TSLA_ADDR, 1e18 + 1);
    }

    function test_creditYield_cumulativeCannotExceedReserve() public {
        _fund(1e18);
        _credit(alice, 0.6e18);

        vm.prank(operator);
        vm.expectRevert(StockVault.YieldNotFunded.selector);
        vault.creditYield(bob, TSLA_ADDR, 0.6e18);
    }

    function test_creditYield_revertsOnZero() public {
        _fund(1e18);
        vm.prank(operator);
        vm.expectRevert(StockVault.ZeroAmount.selector);
        vault.creditYield(alice, TSLA_ADDR, 0);
    }

    function test_claimYield_paysAndResets() public {
        _fund(2e18);
        _credit(alice, 1e18);
        uint256 before = tsla.balanceOf(alice);

        vm.expectEmit(true, true, false, true, address(vault));
        emit StockVault.YieldClaimed(alice, TSLA_ADDR, 1e18);
        vm.prank(alice);
        vault.claimYield(TSLA_ADDR);

        assertEq(tsla.balanceOf(alice), before + 1e18);
        assertEq(vault.yieldOwed(alice, TSLA_ADDR), 0);
        assertEq(vault.totalYieldOwed(TSLA_ADDR), 0);
        assertEq(vault.yieldReserve(TSLA_ADDR), 1e18); // the part not credited stays reserved
        assertEq(vault.totalYieldEarned(alice, TSLA_ADDR), 1e18); // lifetime total is kept
    }

    function test_claimYield_revertsWhenNothingOwed() public {
        vm.prank(alice);
        vm.expectRevert(StockVault.NothingToClaim.selector);
        vault.claimYield(TSLA_ADDR);
    }

    function test_claimYield_cannotClaimTwice() public {
        _fund(1e18);
        _credit(alice, 1e18);

        vm.prank(alice);
        vault.claimYield(TSLA_ADDR);

        vm.prank(alice);
        vm.expectRevert(StockVault.NothingToClaim.selector);
        vault.claimYield(TSLA_ADDR);
    }

    function test_yieldClaim_doesNotTouchPrincipal() public {
        _deposit(alice, AMT);
        _fund(1e18);
        _credit(alice, 1e18);

        vm.startPrank(alice);
        vault.claimYield(TSLA_ADDR);
        vault.withdraw(TSLA_ADDR, AMT);
        vm.stopPrank();

        assertEq(tsla.balanceOf(address(vault)), 0); // everything owed was paid, nothing left over
    }

    // ---------- yield: recognise surplus ----------

    function test_surplus_isTokensBeyondPrincipalAndReserve() public {
        _deposit(alice, AMT);
        assertEq(vault.surplus(TSLA_ADDR), 0);

        tsla.mint(address(vault), 2e18); // tokens arrive without a deposit
        assertEq(vault.surplus(TSLA_ADDR), 2e18);

        _fund(1e18); // funded yield is reserved, not surplus
        assertEq(vault.surplus(TSLA_ADDR), 2e18);
    }

    function test_recognizeYield_movesSurplusToReserve() public {
        _deposit(alice, AMT);
        tsla.mint(address(vault), 2e18);

        vm.expectEmit(true, false, false, true, address(vault));
        emit StockVault.YieldRecognized(TSLA_ADDR, 1.5e18);
        vm.prank(operator);
        vault.recognizeYield(TSLA_ADDR, 1.5e18);

        assertEq(vault.yieldReserve(TSLA_ADDR), 1.5e18);
        assertEq(vault.surplus(TSLA_ADDR), 0.5e18);
    }

    function test_recognizeYield_revertsAboveSurplus() public {
        _deposit(alice, AMT);
        tsla.mint(address(vault), 2e18);

        vm.prank(operator);
        vm.expectRevert(StockVault.NoSurplus.selector);
        vault.recognizeYield(TSLA_ADDR, 2e18 + 1);
    }

    function test_recognizeYield_cannotDipIntoPrincipal() public {
        _deposit(alice, AMT); // no surplus at all
        vm.prank(operator);
        vm.expectRevert(StockVault.NoSurplus.selector);
        vault.recognizeYield(TSLA_ADDR, 1);
    }

    function test_recognizeYield_revertsOnZero() public {
        vm.prank(operator);
        vm.expectRevert(StockVault.ZeroAmount.selector);
        vault.recognizeYield(TSLA_ADDR, 0);
    }

    function test_recognizedYield_canBeCreditedAndClaimed() public {
        _deposit(alice, AMT);
        tsla.mint(address(vault), 2e18);

        vm.prank(operator);
        vault.recognizeYield(TSLA_ADDR, 2e18);
        _credit(alice, 2e18);

        uint256 before = tsla.balanceOf(alice);
        vm.prank(alice);
        vault.claimYield(TSLA_ADDR);
        assertEq(tsla.balanceOf(alice), before + 2e18);

        // principal is intact
        assertEq(tsla.balanceOf(address(vault)), AMT);
    }
}