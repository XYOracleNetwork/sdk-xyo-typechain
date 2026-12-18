// SPDX-License-Identifier: GPL-3.0
pragma solidity ^0.8.26;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {Ownable2Step} from "@openzeppelin/contracts/access/Ownable2Step.sol";
import {Pausable} from "@openzeppelin/contracts/utils/Pausable.sol";

import {EnumerableSet} from "@openzeppelin/contracts/utils/structs/EnumerableSet.sol";

import {ILiquidityPoolDepositBridge} from "./ILiquidityPoolDepositBridge.sol";
import {Retirable} from "../LiquidityPoolBridge/Retirable.sol";

/// @title LiquidityPoolDepositBridge
/// @notice Deposit-only companion to `LiquidityPoolBridge` for destinations
/// that are a prefix plus 20 address bytes, such as an XL1 ML-DSA-65 address
/// (`qm65…`). A deposit moves the caller's tokens straight to the liquidity
/// source and records the full destination.
/// @dev Security properties this contract is meant to keep:
/// - It never holds tokens. The only token call is one
///   `transferFrom(caller, liquiditySource, amount)` per deposit.
/// - It has no payout function, and the owner has no way to move user or
///   reserve funds. The owner can pause, retire, set limits and manage the
///   allowed prefixes, nothing else.
/// - A deposit is rejected before any token moves when the prefix is not
///   allowed, the payload is zero, or the amount is zero or outside the limits.
/// - It starts paused.
/// The token must be a plain ERC-20: no transfer fee, no rebasing and no
/// transfer hooks. The recorded amount is the requested amount.
contract LiquidityPoolDepositBridge is
    ILiquidityPoolDepositBridge,
    Ownable2Step,
    Pausable,
    Retirable
{
    using SafeERC20 for IERC20;
    using EnumerableSet for EnumerableSet.Bytes32Set;

    /// @notice The ML-DSA-65 address prefix (`qm65`), the only prefix allowed at deployment
    bytes32 public constant ML_DSA_65_DEST_PREFIX = "qm65";

    /// @notice The identifier for the remote chain
    address public immutable remoteChain;
    /// @notice The ERC20 token representing the asset being bridged
    IERC20 public immutable token;
    /// @notice The account every deposit is transferred to
    address public immutable liquiditySource;

    /// @notice The minimum amount that can be deposited in a single transaction
    uint256 public minBridgeAmount;
    /// @notice The maximum amount that can be deposited in a single transaction
    uint256 public maxBridgeAmount;

    /// @notice The id of the most recent deposit (0 before the first)
    /// @dev Named and counted as on `LiquidityPoolBridge`: ids start at 1
    uint256 public nextBridgeToId;

    /// @notice Struct to store deposit to remote event data
    struct DepositToRemoteData {
        address srcAddress;
        bytes32 destPrefix;
        bytes20 destPayload;
        uint256 amount;
    }

    /// @notice Mapping of deposit IDs to deposit to remote event data
    mapping(uint256 => DepositToRemoteData) public deposits;

    /// @notice Enumerable set of destination prefixes deposits are accepted for
    EnumerableSet.Bytes32Set private destPrefixes;

    /// @notice Constructor for the LiquidityPoolDepositBridge contract
    /// @dev The owner is set here, so the deployer never has owner rights.
    /// The contract starts paused with only `qm65` allowed.
    /// @param remoteChain_ The identifier for the remote chain
    /// @param token_ The address of the ERC20 representing the asset being bridged
    /// @param liquiditySource_ The account every deposit is transferred to
    /// @param owner_ The account that can pause, retire, set limits and manage prefixes
    /// @param minBridgeAmount_ The minimum amount that can be deposited in a single transaction
    /// @param maxBridgeAmount_ The maximum amount that can be deposited in a single transaction
    constructor(
        address remoteChain_,
        address token_,
        address liquiditySource_,
        address owner_,
        uint256 minBridgeAmount_,
        uint256 maxBridgeAmount_
    ) Ownable(owner_) Retirable() {
        if (remoteChain_ == address(0)) revert RemoteChainZero();
        if (token_ == address(0)) revert TokenZero();
        if (
            liquiditySource_ == address(0) || liquiditySource_ == address(this)
        ) {
            revert LiquiditySourceInvalid(liquiditySource_);
        }
        _requireValidLimits(minBridgeAmount_, maxBridgeAmount_);

        remoteChain = remoteChain_;
        token = IERC20(token_);
        liquiditySource = liquiditySource_;
        minBridgeAmount = minBridgeAmount_;
        maxBridgeAmount = maxBridgeAmount_;

        _allowDestPrefix(ML_DSA_65_DEST_PREFIX);
        _pause();
    }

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
    ) external whenNotRetired whenNotPaused returns (uint256 id) {
        if (!destPrefixes.contains(destPrefix)) {
            revert BridgeDestPrefixNotAllowed(destPrefix);
        }
        if (destPayload == bytes20(0)) {
            revert BridgeDestPayloadZero();
        }
        if (amount == 0) {
            revert BridgeAmountZero();
        }
        if (amount < minBridgeAmount) {
            revert BridgeAmountBelowMin(amount, minBridgeAmount);
        }
        if (amount > maxBridgeAmount) {
            revert BridgeAmountExceedsMax(amount, maxBridgeAmount);
        }

        // Generate a new deposit ID
        id = ++nextBridgeToId;

        // Record the deposit and emit the event before the only external
        // call, so nothing is left to update once the token has been called
        deposits[id] = DepositToRemoteData({
            srcAddress: msg.sender,
            destPrefix: destPrefix,
            destPayload: destPayload,
            amount: amount
        });

        emit DepositedToRemote(
            id,
            msg.sender,
            destPayload,
            destPrefix,
            amount,
            remoteChain
        );

        // Transfer tokens from sender to liquidity source
        token.safeTransferFrom(msg.sender, liquiditySource, amount);
    }

    /// @notice Set a new minimum bridge amount
    /// @param newMin The new minimum bridge amount
    function setMinBridgeAmount(
        uint256 newMin
    ) external whenNotRetired onlyOwner {
        _requireValidLimits(newMin, maxBridgeAmount);
        uint256 oldMin = minBridgeAmount;
        minBridgeAmount = newMin;
        emit MinBridgeAmountUpdated(oldMin, newMin);
    }

    /// @notice Set a new maximum bridge amount
    /// @param newMax The new maximum bridge amount
    function setMaxBridgeAmount(
        uint256 newMax
    ) external whenNotRetired onlyOwner {
        _requireValidLimits(minBridgeAmount, newMax);
        uint256 oldMax = maxBridgeAmount;
        maxBridgeAmount = newMax;
        emit MaxBridgeAmountUpdated(oldMax, newMax);
    }

    /// @notice Start accepting deposits to a destination prefix
    /// @param destPrefix The prefix as left-aligned, zero-padded text of `a-z` and `0-9`
    function allowDestPrefix(
        bytes32 destPrefix
    ) external whenNotRetired onlyOwner {
        _allowDestPrefix(destPrefix);
    }

    /// @notice Stop accepting deposits to a destination prefix
    /// @param destPrefix The prefix to remove from the allowed set
    function removeDestPrefix(
        bytes32 destPrefix
    ) external whenNotRetired onlyOwner {
        if (!destPrefixes.remove(destPrefix)) {
            revert DestPrefixNotAllowed(destPrefix);
        }
        emit DestPrefixRemoved(destPrefix);
    }

    /// @notice Whether deposits to the given destination prefix are accepted
    function isDestPrefixAllowed(
        bytes32 destPrefix
    ) external view returns (bool) {
        return destPrefixes.contains(destPrefix);
    }

    /// @notice Every destination prefix deposits are accepted for
    function allowedDestPrefixes() external view returns (bytes32[] memory) {
        return destPrefixes.values();
    }

    /// @notice Stop accepting deposits until unpaused
    function pause() external whenNotRetired onlyOwner {
        _pause();
    }

    /// @notice Start accepting deposits (the contract is deployed paused)
    function unpause() external whenNotRetired onlyOwner {
        _unpause();
    }

    /// @notice Ownership cannot be renounced: without an owner the contract
    /// could no longer be paused or retired. Retire it instead.
    function renounceOwnership() public pure override {
        revert OwnershipCannotBeRenounced();
    }

    /// @dev Required by the compiler because both Ownable2Step and Retirable
    /// inherit Ownable. Ownership moves in two steps: the new owner must
    /// call `acceptOwnership`.
    function transferOwnership(
        address newOwner
    ) public override(Ownable, Ownable2Step) {
        Ownable2Step.transferOwnership(newOwner);
    }

    /// @dev Required by the compiler, as above
    function _transferOwnership(
        address newOwner
    ) internal override(Ownable, Ownable2Step) {
        Ownable2Step._transferOwnership(newOwner);
    }

    function _retire() internal override {
        // If not paused, pause the contract
        if (!paused()) _pause();
    }

    function _allowDestPrefix(bytes32 destPrefix) private {
        _requireValidDestPrefix(destPrefix);
        if (!destPrefixes.add(destPrefix)) {
            revert DestPrefixAlreadyAllowed(destPrefix);
        }
        emit DestPrefixAllowed(destPrefix);
    }

    /// @dev A prefix is 1 to 32 characters of `a-z` and `0-9`, left-aligned
    /// and padded with zero bytes. The empty prefix, which would stand for a
    /// legacy address, can therefore never be allowed.
    function _requireValidDestPrefix(bytes32 destPrefix) private pure {
        if (destPrefix[0] == 0x00) revert DestPrefixInvalid(destPrefix);
        bool ended = false;
        for (uint256 i = 0; i < 32; i++) {
            bytes1 char = destPrefix[i];
            if (char == 0x00) {
                ended = true;
                continue;
            }
            bool isLowercaseLetter = char >= 0x61 && char <= 0x7a;
            bool isDigit = char >= 0x30 && char <= 0x39;
            if (ended || !(isLowercaseLetter || isDigit)) {
                revert DestPrefixInvalid(destPrefix);
            }
        }
    }

    /// @dev There is always a minimum: 0 < minAmount <= maxAmount
    function _requireValidLimits(
        uint256 minAmount,
        uint256 maxAmount
    ) private pure {
        if (minAmount == 0 || minAmount > maxAmount) {
            revert BridgeAmountLimitsInvalid(minAmount, maxAmount);
        }
    }
}
