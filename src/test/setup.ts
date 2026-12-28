// Loads .env so server modules that validate configuration at import time
// (for example the database client) can be imported in tests.
import "dotenv/config";
