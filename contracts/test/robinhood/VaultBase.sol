// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {PoolKey} from "@uniswap/v4-core/src/types/PoolKey.sol";

import {StockVault} from "../../src/spoke/StockVault.sol";
import {MockMorpho} from "../../src/mocks/MockMorpho.sol";
import {RHBase} from "./RHBase.sol";

/// @notice RHBase plus a StockVault (TSLA only) wired to the real pool, swap helper and a
///         MockMorpho USDG vault, with funded users.
abstract contract VaultBase is RHBase {
    MockMorpho internal morpho;
    StockVault internal vault;

    address internal operator = makeAddr("operator");
    address internal alice = makeAddr("alice");
    address internal bob = makeAddr("bob");

    function setUp() public virtual override {
        super.setUp();

        morpho = new MockMorpho(IERC20(USDG_ADDR), "Mock Morpho USDG", "mUSDG");

        address[] memory toks = new address[](1);
        toks[0] = TSLA_ADDR;
        PoolKey[] memory keys = new PoolKey[](1);
        keys[0] = key;
        vault = new StockVault(address(this), operator, toks, keys, address(helper), USDG_ADDR, address(morpho));

        _fundAndApprove(alice);
        _fundAndApprove(bob);
        _fundAndApprove(operator);
    }

    function _fundAndApprove(address who) internal {
        tsla.mint(who, 100e18);
        vm.prank(who);
        tsla.approve(address(vault), type(uint256).max);
    }
}