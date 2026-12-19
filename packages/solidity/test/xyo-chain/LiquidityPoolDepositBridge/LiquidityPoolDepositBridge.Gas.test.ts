import type { HardhatEthersSigner } from '@nomicfoundation/hardhat-ethers/signers.js'
import { expect } from 'chai'

import { assertEx } from '../helpers/guards.js'
import {
  deployLiquidityPoolBridge, deployLiquidityPoolDepositBridge, deployTestERC20, MlDsa65DestPrefix, randomDestPayload,
} from '../helpers/index.js'
import { ethers, loadFixture } from '../helpers/network.js'

describe('LiquidityPoolDepositBridge.Gas', () => {
  const amount = ethers.parseUnits('1000000', 18)

  let owner: HardhatEthersSigner
  let other: HardhatEthersSigner
  let liquidity: HardhatEthersSigner
  let user: HardhatEthersSigner

  beforeEach(async () => {
    [owner, other, liquidity, user] = await ethers.getSigners()
  })

  // Both bridges share the token and the liquidity source. The depositor and the
  // liquidity source hold tokens before and after, as they would in use.
  const setup = async () => {
    const { token } = await loadFixture(deployTestERC20)
    const tokenAddress = await token.getAddress()
    const depositFixture = () => deployLiquidityPoolDepositBridge(tokenAddress, { liquiditySource: liquidity.address })
    const legacyFixture = () => deployLiquidityPoolBridge(tokenAddress, liquidity.address)
    const { bridge } = await loadFixture(depositFixture)
    const { bridge: legacyBridge } = await loadFixture(legacyFixture)
    await token.connect(owner).mint(liquidity.address, amount)
    await token.connect(owner).mint(user.address, amount * 10n)
    return {
      bridge, legacyBridge, token,
    }
  }

  const gasUsed = async (tx: Promise<{ wait: () => Promise<{ gasUsed: bigint } | null> }>) => assertEx(await (await tx).wait()).gasUsed

  it('should cost less than LiquidityPoolBridge.bridgeToRemote, for the first deposit and for later ones', async () => {
    // Arrange
    const {
      bridge, legacyBridge, token,
    } = await setup()
    const deposit = async () => {
      await token.connect(user).approve(await bridge.getAddress(), amount)
      return await gasUsed(bridge.connect(user).depositToRemote(MlDsa65DestPrefix, randomDestPayload(), amount))
    }
    const legacyDeposit = async () => {
      await token.connect(user).approve(await legacyBridge.getAddress(), amount)
      return await gasUsed(legacyBridge.connect(user).bridgeToRemote(other.address, amount))
    }

    // Act
    const first = await deposit()
    const later = await deposit()
    const legacyFirst = await legacyDeposit()
    const legacyLater = await legacyDeposit()

    // Assert: the first deposit also pays to start the id counter
    expect(first > later).to.equal(true)
    expect(first < legacyFirst).to.equal(true)
    expect(later < legacyLater).to.equal(true)
    // Measured at 143,391 gas against 191,311 for bridgeToRemote (160,491 against
    // 225,511 for the first). A ceiling, so that a change adding a storage write is noticed
    expect(later < 160_000n).to.equal(true)
  })
})
