import { expect } from 'chai'

import {
  advanceBlocks,
  deploySlashModuleV1,
  deploySlashModuleV1WithV2,
  mintAndApprove,
  NETWORK_STAKING_ADDRESS,
  OFFENSE_EQUIVOCATION,
  OFFENSE_INVALID_BLOCK,
  signCertificate,
} from '../helpers/index.js'
import { ethers, loadFixture } from '../helpers/network.js'

const REQUEST_HASH = ethers.id('request')
const ADJUDICATION_HASH = ethers.id('adjudication')

describe('SlashModuleV1', () => {
  /** Stakes `amount` on `staked` from `staker`, so the address has stake to measure or lose. */
  const stakeOn = async (
    fixture: Awaited<ReturnType<typeof deploySlashModuleV1>>,
    staker: { address: string },
    staked: string,
    amount: bigint,
  ) => {
    const signer = await ethers.getSigner(staker.address)
    await mintAndApprove(fixture.token, signer, fixture.staking, amount)
    await fixture.staking.connect(signer).addStake(staked, amount)
  }

  const certificateFor = (accused: string, reporter: string, amount: bigint) => ({
    accused,
    adjudicationHash: ADJUDICATION_HASH,
    amount,
    offenseCode: OFFENSE_EQUIVOCATION,
    reporter,
    requestHash: REQUEST_HASH,
    xl1Block: 1234n,
  })

  describe('deployment', () => {
    it('owns the staking contract so it alone can slash', async () => {
      const { slashModule, staking } = await loadFixture(deploySlashModuleV1)
      expect(await staking.owner()).to.equal(await slashModule.getAddress())
    })

    it('records the unslashable network staking address', async () => {
      const { slashModule } = await loadFixture(deploySlashModuleV1)
      expect(await slashModule.unslashable()).to.equal(NETWORK_STAKING_ADDRESS)
    })

    it('records the configured slash fractions', async () => {
      const { slashModule } = await loadFixture(deploySlashModuleV1)
      expect(await slashModule.slashFractionBps(OFFENSE_EQUIVOCATION)).to.equal(1500)
      expect(await slashModule.slashFractionBps(OFFENSE_INVALID_BLOCK)).to.equal(500)
    })
  })

  describe('submitCertificate', () => {
    it('queues a certificate signed by a quorum of staked validators', async () => {
      const fixture = await loadFixture(deploySlashModuleV1)
      const [accused, v1, v2, reporter] = (await ethers.getSigners()).slice(2)
      const stake = ethers.parseUnits('1000', 18)

      await stakeOn(fixture, accused, accused.address, stake)
      await stakeOn(fixture, v1, v1.address, stake)
      await stakeOn(fixture, v2, v2.address, stake)

      const cert = certificateFor(accused.address, reporter.address, stake / 100n)
      const signatures = await signCertificate(fixture.slashModule, cert, [v1, v2])

      await expect(fixture.slashModule.submitCertificate(cert, signatures))
        .to.emit(fixture.slashModule, 'CertificateSubmitted')
    })

    it('rejects a quorum short of the required count', async () => {
      const fixture = await loadFixture(deploySlashModuleV1)
      const [accused, v1, , reporter] = (await ethers.getSigners()).slice(2)
      const stake = ethers.parseUnits('1000', 18)

      await stakeOn(fixture, accused, accused.address, stake)
      await stakeOn(fixture, v1, v1.address, stake)

      const cert = certificateFor(accused.address, reporter.address, stake / 100n)
      const signatures = await signCertificate(fixture.slashModule, cert, [v1])

      await expect(fixture.slashModule.submitCertificate(cert, signatures))
        .to.be.revertedWith('SlashModule: quorum not met')
    })

    it('refuses a signer below the minimum stake', async () => {
      const fixture = await loadFixture(deploySlashModuleV1)
      const [accused, v1, v2, reporter] = (await ethers.getSigners()).slice(2)
      const stake = ethers.parseUnits('1000', 18)

      await stakeOn(fixture, accused, accused.address, stake)
      await stakeOn(fixture, v1, v1.address, stake)
      // v2 stakes below the validator minimum, so its signature must not count
      await stakeOn(fixture, v2, v2.address, ethers.parseUnits('1', 18))

      const cert = certificateFor(accused.address, reporter.address, stake / 100n)
      const signatures = await signCertificate(fixture.slashModule, cert, [v1, v2])

      await expect(fixture.slashModule.submitCertificate(cert, signatures))
        .to.be.revertedWith('SlashModule: signer below minimum stake')
    })

    it('refuses a signature from the accused', async () => {
      const fixture = await loadFixture(deploySlashModuleV1)
      const [accused, v1, , reporter] = (await ethers.getSigners()).slice(2)
      const stake = ethers.parseUnits('1000', 18)

      await stakeOn(fixture, accused, accused.address, stake)
      await stakeOn(fixture, v1, v1.address, stake)

      const cert = certificateFor(accused.address, reporter.address, stake / 100n)
      const signatures = await signCertificate(fixture.slashModule, cert, [v1, accused])

      await expect(fixture.slashModule.submitCertificate(cert, signatures))
        .to.be.revertedWith('SlashModule: accused cannot sign')
    })

    it('cannot reach quorum by repeating one signature', async () => {
      const fixture = await loadFixture(deploySlashModuleV1)
      const [accused, v1, , reporter] = (await ethers.getSigners()).slice(2)
      const stake = ethers.parseUnits('1000', 18)

      await stakeOn(fixture, accused, accused.address, stake)
      await stakeOn(fixture, v1, v1.address, stake)

      const cert = certificateFor(accused.address, reporter.address, stake / 100n)
      const [signature] = await signCertificate(fixture.slashModule, cert, [v1])

      await expect(fixture.slashModule.submitCertificate(cert, [signature, signature]))
        .to.be.revertedWith('SlashModule: signatures unordered or repeated')
    })

    it('refuses an amount above the offense ceiling', async () => {
      const fixture = await loadFixture(deploySlashModuleV1)
      const [accused, v1, v2, reporter] = (await ethers.getSigners()).slice(2)
      const stake = ethers.parseUnits('1000', 18)

      await stakeOn(fixture, accused, accused.address, stake)
      await stakeOn(fixture, v1, v1.address, stake)
      await stakeOn(fixture, v2, v2.address, stake)

      // equivocation is 15%; ask for half the stake
      const cert = certificateFor(accused.address, reporter.address, stake / 2n)
      const signatures = await signCertificate(fixture.slashModule, cert, [v1, v2])

      await expect(fixture.slashModule.submitCertificate(cert, signatures))
        .to.be.revertedWith('SlashModule: amount over ceiling')
    })

    it('queues a slash against in-window pending after the accused unbonds', async () => {
      const fixture = await loadFixture(deploySlashModuleV1)
      const [accused, v1, v2, reporter] = (await ethers.getSigners()).slice(2)
      const stake = ethers.parseUnits('1000', 18)

      await stakeOn(fixture, accused, accused.address, stake)
      await stakeOn(fixture, v1, v1.address, stake)
      await stakeOn(fixture, v2, v2.address, stake)

      const accusedPosition = await fixture.staking.getStake(accused.address, 0)
      await fixture.staking.connect(accused).removeStake(accusedPosition.id)
      expect(await fixture.staking.activeByAddressStaked(accused.address)).to.equal(0n)
      expect(await fixture.staking.atRiskPendingByAddressStaked(accused.address)).to.equal(stake)

      // equivocation is 15% of at-risk (here, in-window pending only)
      const amount = (stake * 1500n) / 10_000n
      const cert = certificateFor(accused.address, reporter.address, amount)
      const signatures = await signCertificate(fixture.slashModule, cert, [v1, v2])

      await expect(fixture.slashModule.submitCertificate(cert, signatures))
        .to.emit(fixture.slashModule, 'CertificateSubmitted')
    })

    it('excludes expired withdrawable pending stake from the slash ceiling', async () => {
      const fixture = await loadFixture(deploySlashModuleV1)
      const [accused, v1, v2, reporter, nominator] = (await ethers.getSigners()).slice(2)
      const activeStake = ethers.parseUnits('100', 18)
      const expiredPending = ethers.parseUnits('1900', 18)
      const validatorStake = ethers.parseUnits('1000', 18)

      await stakeOn(fixture, nominator, accused.address, expiredPending)
      await stakeOn(fixture, accused, accused.address, activeStake)
      await stakeOn(fixture, v1, v1.address, validatorStake)
      await stakeOn(fixture, v2, v2.address, validatorStake)

      const pendingPos = await fixture.staking.getStake(nominator.address, 0)
      await fixture.staking.connect(nominator).removeStake(pendingPos.id)
      await advanceBlocks(fixture.minWithdrawalBlocks)

      // Expired pending is withdrawable and no longer slashable; at-risk pending must be 0.
      expect(await fixture.staking.atRiskPendingByAddressStaked(accused.address)).to.equal(0n)

      // For a 5% offense (OFFENSE_INVALID_BLOCK), true ceiling is 5% of 100 = 5, NOT 5% of 2000 = 100.
      const inflatedAmount = ethers.parseUnits('100', 18)
      const inflatedCert = {
        ...certificateFor(accused.address, reporter.address, inflatedAmount),
        offenseCode: OFFENSE_INVALID_BLOCK,
      }
      const inflatedSigs = await signCertificate(fixture.slashModule, inflatedCert, [v1, v2])
      await expect(fixture.slashModule.submitCertificate(inflatedCert, inflatedSigs))
        .to.be.revertedWith('SlashModule: amount over ceiling')
      expect(await fixture.slashModule.adjudicationSubmitted(inflatedCert.adjudicationHash)).to.equal(false)

      // Exact 5% of active stake (5) is still accepted.
      const validAmount = (activeStake * 500n) / 10_000n
      const validCert = {
        ...certificateFor(accused.address, reporter.address, validAmount),
        offenseCode: OFFENSE_INVALID_BLOCK,
      }
      const validSigs = await signCertificate(fixture.slashModule, validCert, [v1, v2])
      await expect(fixture.slashModule.submitCertificate(validCert, validSigs))
        .to.emit(fixture.slashModule, 'CertificateSubmitted')
    })

    it('refuses to queue a slash or burn an adjudication hash when active is 0 and pending is expired', async () => {
      const fixture = await loadFixture(deploySlashModuleV1)
      const [accused, v1, v2, reporter] = (await ethers.getSigners()).slice(2)
      const stake = ethers.parseUnits('1000', 18)

      await stakeOn(fixture, accused, accused.address, stake)
      await stakeOn(fixture, v1, v1.address, stake)
      await stakeOn(fixture, v2, v2.address, stake)

      const accusedPos = await fixture.staking.getStake(accused.address, 0)
      await fixture.staking.connect(accused).removeStake(accusedPos.id)
      await advanceBlocks(fixture.minWithdrawalBlocks)

      const cert = certificateFor(accused.address, reporter.address, 1n)
      const signatures = await signCertificate(fixture.slashModule, cert, [v1, v2])
      await expect(fixture.slashModule.submitCertificate(cert, signatures))
        .to.be.revertedWith('SlashModule: amount over ceiling')
      expect(await fixture.slashModule.adjudicationSubmitted(cert.adjudicationHash)).to.equal(false)
    })

    it('works cleanly against a live-V2-shaped AddressStakingV2 without V3 views', async () => {
      const fixture = await loadFixture(deploySlashModuleV1WithV2)
      const [accused, v1, v2, reporter] = (await ethers.getSigners()).slice(2)
      const stake = ethers.parseUnits('1000', 18)

      const stakeOnV2 = async (staker: { address: string }, staked: string, amount: bigint) => {
        const signer = await ethers.getSigner(staker.address)
        await mintAndApprove(fixture.token, signer, fixture.staking, amount)
        await fixture.staking.connect(signer).addStake(staked, amount)
      }

      await stakeOnV2(accused, accused.address, stake)
      await stakeOnV2(v1, v1.address, stake)
      await stakeOnV2(v2, v2.address, stake)

      const amount = (stake * 1500n) / 10_000n
      const cert = certificateFor(accused.address, reporter.address, amount)
      const signatures = await signCertificate(fixture.slashModule, cert, [v1, v2])

      await expect(fixture.slashModule.submitCertificate(cert, signatures))
        .to.emit(fixture.slashModule, 'CertificateSubmitted')

      await advanceBlocks(fixture.executionDelayBlocks)
      await expect(fixture.slashModule.execute(0)).to.emit(fixture.slashModule, 'CertificateExecuted')
      expect(await fixture.staking.activeByAddressStaked(accused.address)).to.equal(stake - amount)
    })

    it('refuses a count-only quorum below the signing floor even when no other validators remain', async () => {
      const fixture = await loadFixture(deploySlashModuleV1)
      const [accused, v1, v2, reporter] = (await ethers.getSigners()).slice(2)
      const whale = ethers.parseUnits('1000', 18)
      const dust = fixture.minValidatorStake

      await stakeOn(fixture, accused, accused.address, whale)
      await stakeOn(fixture, v1, v1.address, dust)
      await stakeOn(fixture, v2, v2.address, dust)

      const cert = certificateFor(accused.address, reporter.address, whale / 100n)
      const signatures = await signCertificate(fixture.slashModule, cert, [v1, v2])

      await expect(fixture.slashModule.submitCertificate(cert, signatures))
        .to.be.revertedWith('SlashModule: signing stake below floor')
    })

    it('refuses a certificate accusing the unslashable network staking address', async () => {
      const fixture = await loadFixture(deploySlashModuleV1)
      const [v1, v2, reporter] = (await ethers.getSigners()).slice(2)
      const floor = fixture.minQuorumStake
      const whale = floor * 3n

      await stakeOn(fixture, v1, NETWORK_STAKING_ADDRESS, whale)
      await stakeOn(fixture, v1, v1.address, floor / 2n)
      await stakeOn(fixture, v2, v2.address, floor / 2n)

      const cert = certificateFor(NETWORK_STAKING_ADDRESS, reporter.address, whale / 100n)
      const signatures = await signCertificate(fixture.slashModule, cert, [v1, v2])

      await expect(fixture.slashModule.submitCertificate(cert, signatures))
        .to.be.revertedWith('SlashModule: unslashable address')
    })

    it('allows honest validators to slash an equivocator when unslashable holds >50% of total active stake', async () => {
      const fixture = await loadFixture(deploySlashModuleV1)
      const [accused, v1, v2, reporter, other] = (await ethers.getSigners()).slice(2)
      const unslashableStake = ethers.parseUnits('7500', 18)
      const accusedStake = ethers.parseUnits('1000', 18)
      const v1Stake = ethers.parseUnits('1000', 18)
      const v2Stake = ethers.parseUnits('500', 18)

      // Unslashable holds 75% of total active stake (7500 / 10000).
      await stakeOn(fixture, v1, NETWORK_STAKING_ADDRESS, unslashableStake)
      await stakeOn(fixture, accused, accused.address, accusedStake)
      await stakeOn(fixture, v1, v1.address, v1Stake)
      await stakeOn(fixture, v2, v2.address, v2Stake)

      const cert = certificateFor(accused.address, reporter.address, accusedStake / 100n)
      const signatures = await signCertificate(fixture.slashModule, cert, [v1, v2])

      await expect(fixture.slashModule.submitCertificate(cert, signatures))
        .to.emit(fixture.slashModule, 'CertificateSubmitted')

      // Majority of remaining non-accused, non-unslashable stake is still enforced.
      await stakeOn(fixture, other, other.address, ethers.parseUnits('2000', 18))
      const secondCert = { ...cert, adjudicationHash: ethers.id('adjudication-2') }
      const secondSignatures = await signCertificate(fixture.slashModule, secondCert, [v1, v2])
      await expect(fixture.slashModule.submitCertificate(secondCert, secondSignatures))
        .to.be.revertedWith('SlashModule: need majority of non-accused stake')
    })

    it('refuses a signature from the unslashable address', async () => {
      const fixture = await loadFixture(deploySlashModuleV1)
      const [accused, v1, unslashableSigner, reporter] = (await ethers.getSigners()).slice(2)
      const Module = await ethers.getContractFactory('SlashModuleV1')
      const customModule = await Module.deploy(
        await fixture.staking.getAddress(),
        unslashableSigner.address,
        fixture.guardian.address,
        fixture.sunsetBlock,
        fixture.executionDelayBlocks,
        fixture.quorumCount,
        fixture.minValidatorStake,
        fixture.minQuorumStake,
        [OFFENSE_EQUIVOCATION, OFFENSE_INVALID_BLOCK],
        [1500, 500],
      )
      await customModule.waitForDeployment()

      const stake = ethers.parseUnits('1000', 18)
      await stakeOn(fixture, accused, accused.address, stake)
      await stakeOn(fixture, v1, v1.address, stake)
      await stakeOn(fixture, unslashableSigner, unslashableSigner.address, stake)

      const cert = certificateFor(accused.address, reporter.address, stake / 100n)
      const signatures = await signCertificate(customModule, cert, [v1, unslashableSigner])

      await expect(customModule.submitCertificate(cert, signatures))
        .to.be.revertedWith('SlashModule: unslashable cannot sign')
    })

    it('allows a majority-stake accused to be slashed when the other signers meet the floor', async () => {
      const fixture = await loadFixture(deploySlashModuleV1)
      const [accused, v1, v2, reporter] = (await ethers.getSigners()).slice(2)
      const floor = fixture.minQuorumStake
      await stakeOn(fixture, accused, accused.address, floor * 3n)
      await stakeOn(fixture, v1, v1.address, floor / 2n)
      await stakeOn(fixture, v2, v2.address, floor / 2n)
      const cert = certificateFor(accused.address, reporter.address, floor / 100n)
      const signatures = await signCertificate(fixture.slashModule, cert, [v1, v2])

      await expect(fixture.slashModule.submitCertificate(cert, signatures))
        .to.emit(fixture.slashModule, 'CertificateSubmitted')
    })

    it('requires strictly more than half the remaining stake even when the floor is met', async () => {
      const fixture = await loadFixture(deploySlashModuleV1)
      const [accused, v1, v2, reporter, other] = (await ethers.getSigners()).slice(2)
      const floor = fixture.minQuorumStake
      await stakeOn(fixture, accused, accused.address, floor * 3n)
      await stakeOn(fixture, v1, v1.address, floor / 2n)
      await stakeOn(fixture, v2, v2.address, floor / 2n)
      await stakeOn(fixture, other, other.address, floor)
      const cert = certificateFor(accused.address, reporter.address, floor / 100n)
      const signatures = await signCertificate(fixture.slashModule, cert, [v1, v2])

      await expect(fixture.slashModule.submitCertificate(cert, signatures))
        .to.be.revertedWith('SlashModule: need majority of non-accused stake')
    })

    it('refuses a second certificate for the same adjudication', async () => {
      const fixture = await loadFixture(deploySlashModuleV1)
      const [accused, v1, v2, reporter] = (await ethers.getSigners()).slice(2)
      const stake = ethers.parseUnits('1000', 18)

      await stakeOn(fixture, accused, accused.address, stake)
      await stakeOn(fixture, v1, v1.address, stake)
      await stakeOn(fixture, v2, v2.address, stake)

      const cert = certificateFor(accused.address, reporter.address, stake / 100n)
      const signatures = await signCertificate(fixture.slashModule, cert, [v1, v2])
      await fixture.slashModule.submitCertificate(cert, signatures)

      await expect(fixture.slashModule.submitCertificate(cert, signatures))
        .to.be.revertedWith('SlashModule: adjudication already submitted')
    })
  })

  describe('execute', () => {
    const queueCertificate = async () => {
      const fixture = await loadFixture(deploySlashModuleV1)
      const [accused, v1, v2, reporter] = (await ethers.getSigners()).slice(2)
      const stake = ethers.parseUnits('1000', 18)

      await stakeOn(fixture, accused, accused.address, stake)
      await stakeOn(fixture, v1, v1.address, stake)
      await stakeOn(fixture, v2, v2.address, stake)

      const amount = stake / 100n
      const cert = certificateFor(accused.address, reporter.address, amount)
      const signatures = await signCertificate(fixture.slashModule, cert, [v1, v2])
      await fixture.slashModule.submitCertificate(cert, signatures)
      return {
        ...fixture, accused, amount, stake,
      }
    }

    it('will not execute before the delay has passed', async () => {
      const { slashModule } = await queueCertificate()
      expect(await slashModule.isExecutable(0)).to.equal(false)
      await expect(slashModule.execute(0)).to.be.revertedWith('SlashModule: still in delay')
    })

    it('burns stake once the delay has passed', async () => {
      const {
        accused, amount, executionDelayBlocks, slashModule, staking,
      } = await queueCertificate()
      const before = await staking.activeByAddressStaked(accused.address)

      await advanceBlocks(executionDelayBlocks)
      expect(await slashModule.isExecutable(0)).to.equal(true)
      await expect(slashModule.execute(0)).to.emit(slashModule, 'CertificateExecuted')

      const after = await staking.activeByAddressStaked(accused.address)
      expect(after).to.be.lessThan(before)
      expect(before - after).to.be.closeTo(amount, amount / 100n)
    })

    it('burns in-window pending that was unbonded before submit', async () => {
      const fixture = await loadFixture(deploySlashModuleV1)
      const [accused, v1, v2, reporter] = (await ethers.getSigners()).slice(2)
      const stake = ethers.parseUnits('1000', 18)

      await stakeOn(fixture, accused, accused.address, stake)
      await stakeOn(fixture, v1, v1.address, stake)
      await stakeOn(fixture, v2, v2.address, stake)

      const accusedPosition = await fixture.staking.getStake(accused.address, 0)
      await fixture.staking.connect(accused).removeStake(accusedPosition.id)

      const amount = (stake * 1500n) / 10_000n
      const cert = certificateFor(accused.address, reporter.address, amount)
      const signatures = await signCertificate(fixture.slashModule, cert, [v1, v2])
      await fixture.slashModule.submitCertificate(cert, signatures)

      await advanceBlocks(fixture.executionDelayBlocks)
      await expect(fixture.slashModule.execute(0)).to.emit(fixture.slashModule, 'CertificateExecuted')

      expect(await fixture.staking.atRiskPendingByAddressStaked(accused.address)).to.equal(stake - amount)
    })

    it('can be executed by anyone, not only the submitter', async () => {
      const { executionDelayBlocks, slashModule } = await queueCertificate()
      const stranger = (await ethers.getSigners())[6]

      await advanceBlocks(executionDelayBlocks)
      await expect(slashModule.connect(stranger).execute(0)).to.emit(slashModule, 'CertificateExecuted')
    })

    it('will not execute twice', async () => {
      const { executionDelayBlocks, slashModule } = await queueCertificate()
      await advanceBlocks(executionDelayBlocks)
      await slashModule.execute(0)
      await expect(slashModule.execute(0)).to.be.revertedWith('SlashModule: already executed')
    })

    it('rejects an unknown certificate', async () => {
      const { slashModule } = await queueCertificate()
      await expect(slashModule.execute(99)).to.be.revertedWith('SlashModule: unknown certificate')
    })
  })

  describe('cancel', () => {
    const queueCertificate = async () => {
      const fixture = await loadFixture(deploySlashModuleV1)
      const [accused, v1, v2, reporter] = (await ethers.getSigners()).slice(2)
      const stake = ethers.parseUnits('1000', 18)

      await stakeOn(fixture, accused, accused.address, stake)
      await stakeOn(fixture, v1, v1.address, stake)
      await stakeOn(fixture, v2, v2.address, stake)

      const cert = certificateFor(accused.address, reporter.address, stake / 100n)
      const signatures = await signCertificate(fixture.slashModule, cert, [v1, v2])
      await fixture.slashModule.submitCertificate(cert, signatures)
      return fixture
    }

    it('lets the guardian stop a queued certificate', async () => {
      const {
        guardian, slashModule, executionDelayBlocks,
      } = await queueCertificate()

      await expect(slashModule.connect(guardian).cancel(0)).to.emit(slashModule, 'CertificateCancelled')
      await advanceBlocks(executionDelayBlocks)
      await expect(slashModule.execute(0)).to.be.revertedWith('SlashModule: cancelled')
    })

    it('is closed to everyone but the guardian', async () => {
      const { slashModule } = await queueCertificate()
      const stranger = (await ethers.getSigners())[6]
      await expect(slashModule.connect(stranger).cancel(0)).to.be.revertedWith('SlashModule: guardian only')
    })

    it('stops working after the sunset block, permanently', async () => {
      const fixture = await loadFixture(deploySlashModuleV1)
      const [accused, v1, v2, reporter] = (await ethers.getSigners()).slice(2)
      const stake = ethers.parseUnits('1000', 18)

      await stakeOn(fixture, accused, accused.address, stake)
      await stakeOn(fixture, v1, v1.address, stake)
      await stakeOn(fixture, v2, v2.address, stake)

      const cert = certificateFor(accused.address, reporter.address, stake / 100n)
      const signatures = await signCertificate(fixture.slashModule, cert, [v1, v2])
      await fixture.slashModule.submitCertificate(cert, signatures)

      const sunset = await fixture.slashModule.guardianSunsetBlock()
      const now = BigInt(await ethers.provider.getBlockNumber())
      await advanceBlocks(Number(sunset - now) + 1)

      await expect(fixture.slashModule.connect(fixture.guardian).cancel(0))
        .to.be.revertedWith('SlashModule: guardian expired')
    })
  })
})
