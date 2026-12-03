UPDATE wa_bot_settings SET ignore_personal = 0, instructions = REPLACE(instructions, 'classify as "personal" and leave reply empty.', 'classify as "personal" and reply naturally.') WHERE id = 1;
