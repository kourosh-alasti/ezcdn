import { readFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

const SQLITE_BUSY = 5;

export function acquireLock(path, busyMessage) {
	const database = new DatabaseSync(path);
	try {
		database.exec("BEGIN IMMEDIATE");
		return database;
	} catch (error) {
		database.close();
		if (error.errcode !== SQLITE_BUSY) throw error;
		throw new Error(busyMessage);
	}
}

export function acquireDeploymentLock(installDir) {
	return acquireLock(
		join(installDir, "deploy.lock"),
		"A Wrangler deployment is still running for this checkout. Retry when it finishes.",
	);
}

// The installer also preloads this module in Wrangler's actual CLI process so
// the deployment lock stays held if the installer itself is interrupted.
const installDir = process.env.EZCDN_DEPLOY_INSTALL_DIR;
const owner = process.env.EZCDN_DEPLOY_OWNER;
if (installDir && owner) {
	delete process.env.EZCDN_DEPLOY_INSTALL_DIR;
	delete process.env.EZCDN_DEPLOY_OWNER;
	const lock = acquireDeploymentLock(installDir);
	if (readFileSync(join(installDir, "deploy-owner"), "utf8") !== owner) {
		lock.close();
		throw new Error("A newer ezcdn install superseded this deployment.");
	}
	process.once("exit", () => lock.close());
}
