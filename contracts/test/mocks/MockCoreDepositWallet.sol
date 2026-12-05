// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {ICoreDepositWallet} from "../../src/interfaces/ICoreDepositWallet.sol";

/// @notice Test stand-in for Circle's CoreDepositWallet: pulls the USDC and remembers who was credited.
///         `returnTo` simulates USDC coming back from HyperCore.
contract MockCoreDepositWallet is ICoreDepositWallet {
    IERC20 public immutable asset;
    mapping(address => uint256) public credited;

    constructor(IERC20 asset_) {
        asset = asset_;
    }

    function depositFor(address recipient, uint256 amount, uint32) external {
        credited[recipient] += amount;
        asset.transferFrom(msg.sender, address(this), amount);
    }

    function returnTo(address to, uint256 amount) external {
        asset.transfer(to, amount);
    }
}