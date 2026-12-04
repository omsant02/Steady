// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {IAggregatorV3} from "../interfaces/IAggregatorV3.sol";

/// @notice TESTNET MOCK of a Chainlink price feed. Same interface, price set by the owner.
contract MockFeed is IAggregatorV3 {
    address public immutable owner;
    int256 private _answer;
    uint256 private _updatedAt;
    uint80 private _round;

    error NotOwner();

    constructor(int256 initialAnswer) {
        owner = msg.sender;
        _answer = initialAnswer;
        _updatedAt = block.timestamp;
        _round = 1;
    }

    function decimals() external pure returns (uint8) {
        return 8;
    }

    /// @notice set a new price, stamped with the current time
    function setPrice(int256 newAnswer) external {
        if (msg.sender != owner) revert NotOwner();
        _answer = newAnswer;
        _updatedAt = block.timestamp;
        _round += 1;
    }

    /// @notice force an old timestamp to simulate a stale feed (market closed)
    function setUpdatedAt(uint256 ts) external {
        if (msg.sender != owner) revert NotOwner();
        _updatedAt = ts;
    }

    function latestRoundData() external view returns (uint80, int256, uint256, uint256, uint80) {
        return (_round, _answer, _updatedAt, _updatedAt, _round);
    }
}