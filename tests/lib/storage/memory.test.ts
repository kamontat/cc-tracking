import { repositoryClockContract, repositoryContract } from "#lib/storage/contract"
import { InMemoryRepository } from "#lib/storage/repository"

repositoryContract("in-memory", () => new InMemoryRepository())

repositoryClockContract("in-memory", (now) => new InMemoryRepository({ now }))
