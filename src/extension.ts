import vscode from 'vscode';
import { getDebugLoggingEnabled } from './config';
import { WALKTHROUGH_ID, WELCOME_SHOWN_KEY } from './consts';
import { t } from './i18n';
import { logger } from './logger';
import { KimiChatProvider } from './provider';

let activeProvider: KimiChatProvider | undefined;

export function activate(context: vscode.ExtensionContext) {
	logger.info(
		`Activating extension version=${context.extension.packageJSON.version}` +
			` debug=${getDebugLoggingEnabled()}`,
	);

	context.subscriptions.push(
		vscode.commands.registerCommand('kimi-copilot.showLogs', () => logger.show()),
		vscode.commands.registerCommand('kimi-copilot.getApiKey', () =>
			vscode.env.openExternal(vscode.Uri.parse('https://platform.moonshot.cn/console/api-keys')),
		),
		vscode.commands.registerCommand('kimi-copilot.openSettings', () =>
			vscode.commands.executeCommand('workbench.action.openSettings', 'kimi-copilot'),
		),
	);

	try {
		const provider = new KimiChatProvider(context);
		activeProvider = provider;

		context.subscriptions.push(
			vscode.commands.registerCommand('kimi-copilot.setApiKey', () =>
				provider.configureApiKey(),
			),
			vscode.commands.registerCommand('kimi-copilot.clearApiKey', () => provider.clearApiKey()),
			vscode.commands.registerCommand('kimi-copilot.setVisionModel', () =>
				provider.setVisionProxyModel(),
			),
			vscode.lm.registerLanguageModelChatProvider('kimi', provider),
		);

		// Fix(#12): configurationSchema (Thinking Effort dropdown) is a non-public
		// field that Copilot Chat does not persist in its chatLanguageModels.json
		// cache. On startup, Copilot Chat initialises the model picker from cache
		// and silently drops configurationSchema, so the per-model config menu
		// never appears on first launch.
		//
		// Re-firing onDidChangeLanguageModelChatInformation here forces Copilot
		// Chat to re-query our provider through the full (non-cached) path, which
		// correctly picks up configurationSchema.
		//
		// This works because registerLanguageModelChatProvider() is synchronous,
		// so the provider is fully registered before we fire the refresh and the
		// host has already subscribed to receive the change. Copilot Chat can then
		// re-query complete model information through the non-cached path. The
		// extensionDependencies on github.copilot-chat in package.json
		// additionally guarantees Copilot Chat is fully activated before this
		// extension's activate() runs, eliminating any activation ordering race.
		provider.refreshModelPicker();

		void showWelcomeIfNeeded(context, provider).catch((error) => {
			logger.warn(t('extension.welcomeFailed'), error);
		});

		logger.info(`Extension activated version=${context.extension.packageJSON.version}`);
	} catch (error) {
		activeProvider = undefined;
		logger.error('Failed to activate Kimi extension', error);
		void vscode.window.showErrorMessage(t('extension.activateFailed'));
		throw error;
	}
}

async function showWelcomeIfNeeded(
	context: vscode.ExtensionContext,
	provider: KimiChatProvider,
): Promise<void> {
	if (context.globalState.get<boolean>(WELCOME_SHOWN_KEY)) {
		return;
	}
	if (await provider.hasApiKey()) {
		await context.globalState.update(WELCOME_SHOWN_KEY, true);
		return;
	}

	await vscode.commands.executeCommand('workbench.action.openWalkthrough', WALKTHROUGH_ID, false);
	await context.globalState.update(WELCOME_SHOWN_KEY, true);
}

export async function deactivate() {
	try {
		await activeProvider?.prepareForDeactivate();
	} catch (error) {
		logger.warn(t('extension.deactivateFailed'), error);
	} finally {
		activeProvider = undefined;
		logger.info('Extension deactivated');
		logger.dispose();
	}
}
