import { RedisStore, type RedisReply } from 'rate-limit-redis';
import type IORedis from 'ioredis';

/**
 * Builds a rate-limit store backed by Redis. The caller owns `client`: it must
 * already be connected and ready when the limiter is created, because the store
 * loads its Lua scripts during express-rate-limit's store init. This function
 * does not connect or close the client.
 */
export function createRedisStore(client: Pick<IORedis, 'call'>): RedisStore {
    return new RedisStore({
        sendCommand: (command: string, ...args: string[]) => client.call(command, ...args) as Promise<RedisReply>,
        prefix: 'rl:',
    });
}
