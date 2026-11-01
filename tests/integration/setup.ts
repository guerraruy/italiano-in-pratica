import { requireTestEnvironment } from "../fixtures/test-environment";

// Every database suite must use the dedicated throwaway stack, never .env.local.
requireTestEnvironment();
