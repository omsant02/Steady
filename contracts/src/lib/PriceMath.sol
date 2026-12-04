// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {FullMath} from "@uniswap/v4-core/src/libraries/FullMath.sol";

library PriceMath {
    uint256 internal constant Q96 = 2 ** 96;

    /// @notice price of token1 quoted in token0 (e.g. USDG per TSLA), scaled by `scale`
    /// @dev raw pool price = token1/token0 (raw units). token0 per token1 = 1/raw.
    /// scale = 10^(decimals1 - decimals0 + oracleDecimals) = 10^(18 - 6 + 8) = 1e20 for USDG/TSLA.
    /// Done in two mulDiv steps so nothing overflows.
    function token0PerToken1(uint160 sqrtPriceX96, uint256 scale) internal pure returns (uint256) {
        uint256 step = FullMath.mulDiv(scale, Q96, sqrtPriceX96);
        return FullMath.mulDiv(step, Q96, sqrtPriceX96);
    }

    /// @notice |a - b| / b in basis points
    function deviationBps(uint256 a, uint256 b) internal pure returns (uint256) {
        uint256 diff = a > b ? a - b : b - a;
        return FullMath.mulDiv(diff, 10_000, b);
    }
}