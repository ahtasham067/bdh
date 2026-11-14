// Utility to clean up console logs in production
export const cleanupConsoleLogs = () => {
  if (process.env.NODE_ENV === 'production') {
    // Override console methods to reduce warnings
    const originalLog = console.log;
    const originalWarn = console.warn;
    const originalError = console.error;
    
    console.log = (...args: any[]) => {
      // Only log in development
      if (process.env.NODE_ENV !== 'production') {
        originalLog(...args);
      }
    };
    
    console.warn = (...args: any[]) => {
      // Only warn in development
      if (process.env.NODE_ENV !== 'production') {
        originalWarn(...args);
      }
    };
    
    console.error = (...args: any[]) => {
      // Always log errors, even in production
      originalError(...args);
    };
  }
};
