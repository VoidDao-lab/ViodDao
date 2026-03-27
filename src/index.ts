#!/usr/bin/env node
import { Command } from 'commander';
import { createAuthCommand } from './commands/auth/index.js';
import { createBotCommand } from './commands/bot.js';

const program = new Command();

program
  .name('claude')
  .description('VoidDao CLI - Interact with Claude AI')
  .version('0.1.0');

program.addCommand(createAuthCommand());
program.addCommand(createBotCommand());

program.parse(process.argv);
