// SPDX-License-Identifier: GPL-3.0
pragma solidity ^0.8.26;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";

/// @title ILiquidityPoolDepositBridge
/// @notice Deposit-only bridge to a remote chain whose destination addresses
/// are a prefix naming the signing algorithm plus 20 address bytes (for
/// example an XL1 ML-DSA-65 address, `qm65…`).
/// @dev There is intentionally no payout function. Payouts from the remote
/// chain, and deposits to legacy (unprefixed) addresses, stay on
/// `LiquidityPoolBridge`.
interface ILiquidityPoolDepositBridge {
    /// @notice Thrown when the remote chain identifier is the zero address
    error RemoteChainZero();
    /// @notice Thrown when the token is the zero address
    error TokenZero();
    /// @notice Thrown when the liquidity source is the zero address or this contract
    error LiquiditySourceInvalid(address liquiditySource);
    /// @notice Thrown when the minimum is zero or exceeds the maximum
    error BridgeAmountLimitsInvalid(uint256 minAmount, uint256 maxAmount);
    /// @notice Thrown when the destination prefix is not in the allowed set
    error BridgeDestPrefixNotAllowed(bytes32 destPrefix);
    /// @notice Thrown when the destination payload is all zero bytes
    error BridgeDestPayloadZero();
    /// @notice Thrown when bridged amount provided is zero
    error BridgeAmountZero();
    /// @notice Thrown when bridged amount is below the minimum allowed
    error BridgeAmountBelowMin(uint256 amount, uint256 minAllowed);
    /// @notice Thrown when bridged amount exceeds maximum allowed
    error BridgeAmountExceedsMax(uint256 amount, uint256 maxAllowed);
    /// @notice Thrown when a prefix is not left-aligned, zero-padded text of `a-z` and `0-9`
    error DestPrefixInvalid(bytes32 destPrefix);
    /// @notice Thrown when allowing a prefix that is already allowed
    error DestPrefixAlreadyAllowed(bytes32 destPrefix);
    /// @notice Thrown when removing a prefix that is not allowed
    error DestPrefixNotAllowed(bytes32 destPrefix);
    /// @notice Thrown when the owner tries to renounce ownership
    error OwnershipCannotBeRenounced();

    /// @notice Emitted when a deposit to the remote chain is recorded
    /// @dev Deliberately not `BridgedToRemote`: the name, the argument types
    /// and therefore the topic differ, so a reader of `LiquidityPoolBridge`
    /// events can never decode this as a legacy deposit. `destPayload` is a
    /// `bytes20`, so as a topic it is left-aligned, unlike an `address`.
    /// @param id The deposit id, counted from 1
    /// @param srcAddress The account the tokens were taken from
    /// @param destPayload The 20 address bytes of the destination
    /// @param destPrefix The destination's address prefix, as left-aligned text
    /// @param amount The amount of tokens deposited
    /// @param remoteChain The identifier for the remote chain
    event DepositedToRemote(
        uint256 indexed id,
        address indexed srcAddress,
        bytes20 indexed destPayload,
        bytes32 destPrefix,
        uint256 amount,
        address remoteChain
    );

    /// @notice Emitted when the minimum bridge amount is updated
    event MinBridgeAmountUpdated(uint256 oldAmount, uint256 newAmount);

    /// @notice Emitted when the maximum bridge amount is updated
    event MaxBridgeAmountUpdated(uint256 oldAmount, uint256 newAmount);

    /// @notice Emitted when a destination prefix is added to the allowed set
    event DestPrefixAllowed(bytes32 indexed destPrefix);

    /// @notice Emitted when a destination prefix is removed from the allowed set
    event DestPrefixRemoved(bytes32 indexed destPrefix);

    /// @notice The identifier for the remote chain
    function remoteChain() external view returns (address);

    /// @notice The ERC20 token representing the asset being bridged
    function token() external view returns (IERC20);

    /// @notice The account every deposit is transferred to
    function liquiditySource() external view returns (address);

    /// @notice The minimum amount that can be deposited in a single transaction
    function minBridgeAmount() external view returns (uint256);

    /// @notice The maximum amount that can be deposited in a single transaction
    function maxBridgeAmount() external view returns (uint256);

    /// @notice The id of the most recent deposit, and so the number of deposits
    /// @dev Named and counted as on `LiquidityPoolBridge`: the first deposit
    /// has id 1, and this is 0 until then.
    function nextBridgeToId() external view returns (uint256);

    /// @notice The recorded deposit for an id (all zero for an unknown id)
    function deposits(
        uint256 id
    )
        external
        view
        returns (
            address srcAddress,
            bytes32 destPrefix,
            bytes20 destPayload,
            uint256 amount
        );

    /// @notice Whether deposits to the given destination prefix are accepted
    function isDestPrefixAllowed(
        bytes32 destPrefix
    ) external view returns (bool);

    /// @notice Every destination prefix deposits are accepted for
    function allowedDestPrefixes() external view returns (bytes32[] memory);

    /// @notice Deposit tokens to be credited to an address on the remoteChain
    /// @param destPrefix The destination's address prefix as left-aligned,
    /// zero-padded ASCII text (`qm65` is `0x716d3635` followed by zeros)
    /// @param destPayload The 20 address bytes of the destination
    /// @param amount The amount of tokens being deposited
    /// @return id The id of the recorded deposit
    function depositToRemote(
        bytes32 destPrefix,
        bytes20 destPayload,
        uint256 amount
    ) external returns (uint256 id);

    /// @notice Set a new minimum bridge amount
    function setMinBridgeAmount(uint256 newMin) external;

    /// @notice Set a new maximum bridge amount
    function setMaxBridgeAmount(uint256 newMax) external;

    /// @notice Start accepting deposits to a destination prefix
    function allowDestPrefix(bytes32 destPrefix) external;

    /// @notice Stop accepting deposits to a destination prefix
    function removeDestPrefix(bytes32 destPrefix) external;
}
