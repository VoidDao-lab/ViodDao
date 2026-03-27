import Conf from 'conf';
import os from 'os';
import path from 'path';

interface ConfigSchema {
  apiKey: string;
  model: string;
  loggedInAt: string;
}

const conf = new Conf<ConfigSchema>({
  projectName: 'vioddao',
  configName: 'credentials',
  schema: {
    apiKey: {
      type: 'string',
      default: '',
    },
    model: {
      type: 'string',
      default: 'claude-sonnet-4-6',
    },
    loggedInAt: {
      type: 'string',
      default: '',
    },
  },
});

export function getApiKey(): string {
  return conf.get('apiKey') || process.env.ANTHROPIC_API_KEY || '';
}

export function setApiKey(key: string): void {
  conf.set('apiKey', key);
  conf.set('loggedInAt', new Date().toISOString());
}

export function getModel(): string {
  return conf.get('model');
}

export function setModel(model: string): void {
  conf.set('model', model);
}

export function clearCredentials(): void {
  conf.delete('apiKey');
  conf.delete('loggedInAt');
}

export function isLoggedIn(): boolean {
  return !!getApiKey();
}

export function getLoggedInAt(): string {
  return conf.get('loggedInAt') || '';
}

export function getConfigPath(): string {
  return conf.path;
}
