export { isStandaloneMode, setDetectedStaticExport } from './client/transport';
export {
  getCurrentUser,
  loginAsGuest,
  loginUser,
  logoutUser,
  registerUser,
} from './client/auth';
export {
  createCategory,
  createWallet,
  deleteCategory,
  deleteTransaction,
  deleteWallet,
  getBootstrapData,
  saveTransactions,
  updateTransaction,
} from './client/finance';
export {
  contributeSavingsGoal,
  createDebt,
  createOuting,
  createRecurring,
  createSavingsGoal,
  deleteDebt,
  deleteOuting,
  deleteRecurring,
  deleteSavingsGoal,
  processDueRecurring,
  recordDebtPayment,
  saveBudget,
  toggleRecurring,
  updateOuting,
} from './client/planning';
export {
  askFinancialAssistant,
  getAiStatus,
  getInsights,
  getSavedAiPrefs,
  learnCategoryRule,
  parseSmartInput,
  saveAiPrefs,
  testAiConnection,
  type ExtendedAiStatus,
  type SavedAiPrefs,
} from './client/ai';
export {
  getPendingSyncCount,
  getSyncServerUrl,
  importBackup,
  setSyncServerUrl,
  syncPendingMutations,
} from './client/backup';
export {
  createLifeHabit,
  createLifeProject,
  createLifeTask,
  deleteFocusSession,
  deleteLifeHabit,
  deleteLifeProject,
  deleteLifeTask,
  logFocusSession,
  toggleLifeHabitDate,
  toggleLifeTask,
  updateLifeProject,
  updateLifeTask,
} from './client/life';
