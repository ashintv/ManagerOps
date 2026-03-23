/**
 * @deprecated This file is deprecated. Import services directly from services.ts instead.
 * 
 * This file now re-exports services from services.ts to maintain backward compatibility
 * with existing routes that import from config.ts.
 * 
 * For new code, import directly from './services.js':
 * import { redis_service, kafka_service, agent_service, git_service, slack_service } from './services.js';
 */

export { redis_service, kafka_service, agent_service, git_service, slack_service } from './services.js';

// Made with Bob
