// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {IPoolManager} from "@uniswap/v4-core/src/interfaces/IPoolManager.sol";
import {IUnlockCallback} from "@uniswap/v4-core/src/interfaces/callback/IUnlockCallback.sol";
import {PoolKey} from "@uniswap/v4-core/src/types/PoolKey.sol";
import {Currency} from "@uniswap/v4-core/src/types/Currency.sol";
import {BalanceDelta} from "@uniswap/v4-core/src/types/BalanceDelta.sol";
import {SwapParams} from "@uniswap/v4-core/src/types/PoolOperation.sol";
import {TickMath} from "@uniswap/v4-core/src/libraries/TickMath.sol";

/// @title SwapHelper
/// @notice Exact-input swap router that settles directly with the Uniswap v4 PoolManager.
///         Stateless: it pulls the input from the caller and delivers the output to the caller,
///         so it never holds funds between calls and cannot be used to move anyone else's tokens.
///         This is the address a pool hook sees as `sender`, so it is the one to register as guarded.
contract SwapHelper is IUnlockCallback {
    IPoolManager public immutable manager;

    struct SwapData {
        address user;
        PoolKey key;
        bool zeroForOne;
        uint256 amountIn;
        uint256 minAmountOut;
    }

    error NotPoolManager();
    error TooLittleReceived(uint256 got, uint256 min);
    error TransferFailed();

    constructor(IPoolManager _manager) {
        manager = _manager;
    }

    /// @notice Swap exactly `amountIn` of the input token. Caller must approve this contract first.
    function swapExactIn(PoolKey calldata key, bool zeroForOne, uint256 amountIn, uint256 minAmountOut)
        external
        returns (uint256 amountOut)
    {
        Currency inCurrency = zeroForOne ? key.currency0 : key.currency1;

        // Pull the input tokens from the caller into this helper.
        _safeTransferFrom(Currency.unwrap(inCurrency), msg.sender, address(this), amountIn);

        // Unlock the PoolManager; it calls unlockCallback below.
        bytes memory result =
            manager.unlock(abi.encode(SwapData(msg.sender, key, zeroForOne, amountIn, minAmountOut)));
        amountOut = abi.decode(result, (uint256));
    }

    /// @notice Called by the PoolManager while it is unlocked.
    function unlockCallback(bytes calldata data) external returns (bytes memory) {
        if (msg.sender != address(manager)) revert NotPoolManager();
        SwapData memory s = abi.decode(data, (SwapData));

        // 1. Swap. Negative amountSpecified = exact input. Widest price limit = no practical limit;
        //    the hook's post-swap price check and `minAmountOut` bound the result instead.
        BalanceDelta delta = manager.swap(
            s.key,
            SwapParams({
                zeroForOne: s.zeroForOne,
                amountSpecified: -int256(s.amountIn),
                sqrtPriceLimitX96: s.zeroForOne ? TickMath.MIN_SQRT_PRICE + 1 : TickMath.MAX_SQRT_PRICE - 1
            }),
            ""
        );

        (Currency inCur, Currency outCur) =
            s.zeroForOne ? (s.key.currency0, s.key.currency1) : (s.key.currency1, s.key.currency0);
        (int128 inAmt, int128 outAmt) =
            s.zeroForOne ? (delta.amount0(), delta.amount1()) : (delta.amount1(), delta.amount0());

        uint256 owed = uint256(uint128(-inAmt)); // what we must pay in
        uint256 got = uint256(uint128(outAmt)); // what we receive
        if (got < s.minAmountOut) revert TooLittleReceived(got, s.minAmountOut);

        // 2. Pay what we owe: sync, transfer to the manager, settle.
        manager.sync(inCur);
        _safeTransfer(Currency.unwrap(inCur), address(manager), owed);
        manager.settle();

        // 3. Take what we are owed and send it to the user.
        manager.take(outCur, s.user, got);

        // 4. Refund any input that was not used.
        if (s.amountIn > owed) {
            _safeTransfer(Currency.unwrap(inCur), s.user, s.amountIn - owed);
        }

        return abi.encode(got);
    }

    // ---- minimal safe ERC20 helpers (work with tokens that return nothing) ----

    function _safeTransfer(address token, address to, uint256 amount) internal {
        (bool ok, bytes memory ret) = token.call(abi.encodeWithSelector(0xa9059cbb, to, amount));
        if (!ok || (ret.length != 0 && !abi.decode(ret, (bool)))) revert TransferFailed();
    }

    function _safeTransferFrom(address token, address from, address to, uint256 amount) internal {
        (bool ok, bytes memory ret) = token.call(abi.encodeWithSelector(0x23b872dd, from, to, amount));
        if (!ok || (ret.length != 0 && !abi.decode(ret, (bool)))) revert TransferFailed();
    }
}