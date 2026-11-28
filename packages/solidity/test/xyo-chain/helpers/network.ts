import { network } from 'hardhat'

/**
 * A single shared Hardhat 3 network connection for the whole mocha run.
 *
 * Hardhat 3 no longer exposes `hre.ethers`; ethers and the network helpers
 * hang off a connection instead. Tests and helpers must share one connection
 * so that contracts, signers and `loadFixture` snapshots all target the same
 * simulated chain.
 */
export const { ethers, networkHelpers } = await network.getOrCreate()

type ConnectionFixture<T> = Parameters<typeof networkHelpers.loadFixture<T>>[0]

const argumentlessFixtures = new WeakMap<() => Promise<unknown>, ConnectionFixture<unknown>>()

/**
 * Hardhat 2 style `loadFixture`: the fixture is called with no arguments.
 *
 * Hardhat 3 passes the network connection as the first argument, which would
 * land in the default parameters of fixtures such as `deployAddressStakingV2`.
 * Each fixture gets one stable wrapper, so snapshots are still cached per fixture.
 */
export async function loadFixture<T>(fixture: () => Promise<T>): Promise<T> {
  // anonymous fixtures go straight through so Hardhat still rejects them
  if (fixture.name === '') return await networkHelpers.loadFixture(fixture)
  let wrapped = argumentlessFixtures.get(fixture) as ConnectionFixture<T> | undefined
  if (wrapped === undefined) {
    wrapped = async () => await fixture()
    Object.defineProperty(wrapped, 'name', { value: fixture.name })
    argumentlessFixtures.set(fixture, wrapped as ConnectionFixture<unknown>)
  }
  return await networkHelpers.loadFixture(wrapped)
}
