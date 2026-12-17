export {
  CategorizationModule,
  type CategorizationOptions,
} from './categorization.module.js';
export {
  CategorizationRepository,
  type RuleData,
  type RuleView,
} from './categorization.repository.js';
export {
  CategorizationService,
  type RuleInput,
} from './categorization.service.js';
export { categorize, compilePattern } from './rule-engine.js';
