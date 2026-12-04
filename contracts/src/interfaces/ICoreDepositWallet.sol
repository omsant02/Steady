// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

/// @notice Circle's CoreDepositWallet on HyperEVM: credits USDC to a HyperCore account.
///         destinationId: 0 = perps account, type(uint32).max = spot.
interface ICoreDepositWallet {
    function depositFor(address recipient, uint256 amount, uint32 destinationId) external;
}