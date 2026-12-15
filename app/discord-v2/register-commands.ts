import { REST, Routes, SlashCommandBuilder, ContextMenuCommandBuilder, ApplicationCommandType } from 'discord.js';
import * as dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });

const commands = [
  // 1. /search - Search for cards
  new SlashCommandBuilder()
    .setName('search')
    .setDescription('Look up a card by name, or describe the cards you want')
    .addStringOption(opt =>
      opt
        .setName('name')
        .setDescription('e.g. Command and Conquer, or "blue block 3 that levia can play"')
        .setMaxLength(300)
        .setRequired(true)
    ),

  // 2. /binder - View binders (SIMPLIFIED: only user parameter)
  new SlashCommandBuilder()
    .setName('binder')
    .setDescription('View a user\'s binder(s) - shows selection menu for choosing specific binder')
    .addUserOption(opt =>
      opt
        .setName('user')
        .setDescription('The Discord user (defaults to yourself)')
        .setRequired(false)
    ),

  // 3. /wants - View wants list
  new SlashCommandBuilder()
    .setName('wants')
    .setDescription('Get the wants list for a user')
    .addUserOption(opt =>
      opt
        .setName('user')
        .setDescription('The Discord user')
        .setRequired(true)
    ),

  // 4. /trade - Simple trade analysis
  new SlashCommandBuilder()
    .setName('trade')
    .setDescription('See trade opportunities with a user or everyone at a store')
    .addUserOption(opt =>
      opt
        .setName('user')
        .setDescription('The user to check trades with')
        .setRequired(false)
    )
    .addStringOption(opt =>
      opt
        .setName('store')
        .setDescription('Your favorited store — shows all trade matches with other followers')
        .setRequired(false)
        .setAutocomplete(true)
    )
    .addBooleanOption(opt =>
      opt
        .setName('any_printing')
        .setDescription('With a user: match any printing of the cards you want, not just the exact one')
        .setRequired(false)
    ),

  // 5. /deck - View a user's deck list
  new SlashCommandBuilder()
    .setName('deck')
    .setDescription('View a user\'s deck list')
    .addUserOption(opt =>
      opt
        .setName('user')
        .setDescription('The Discord user (defaults to yourself)')
        .setRequired(false)
    ),

  // 6. /needs - Cards you still need for one of your decks
  new SlashCommandBuilder()
    .setName('needs')
    .setDescription('List the cards you still need for one of your decks'),

  // NEW: Context menu commands (right-click on users)
  new ContextMenuCommandBuilder()
    .setName('Show Binder')
    .setType(ApplicationCommandType.User),

  // Same needs flow, but the final list posts publicly to the channel
  new ContextMenuCommandBuilder()
    .setName('Deck Needs')
    .setType(ApplicationCommandType.User),

  new ContextMenuCommandBuilder()
    .setName('Show Wants List')
    .setType(ApplicationCommandType.User),

].map(cmd => cmd.toJSON());

const rest = new REST({ version: '10' }).setToken(process.env.DISCORD_BOT_TOKEN as string);

(async () => {
  try {
    console.log('Registering slash commands and context menu commands...');
    console.log(`Registering ${commands.length} commands:`);
    
    // Log each command with its type
    commands.forEach(cmd => {
      const type = cmd.type === 2 ? 'Context Menu' : 'Slash Command';
      console.log(`  - ${cmd.name} (${type})`);
    });
    
    await rest.put(
      Routes.applicationCommands(process.env.DISCORD_CLIENT_ID),      
      { body: commands }
    );
    
    console.log('✅ All commands registered successfully.');
    const slashCommands = commands.filter(c => c.type === 1 || !c.type).map(c => `/${c.name}`);
    const contextCommands = commands.filter(c => c.type === 2).map(c => `"${c.name}"`);
    
    if (slashCommands.length) console.log('Slash commands:', slashCommands.join(', '));
    if (contextCommands.length) console.log('Context menu commands:', contextCommands.join(', '));
    
  } catch (error) {
    console.error('❌ Error registering commands:', error);
  }
})();
