<!--
Platform fragments for the app developer on RecursicaChat 2.0.

Its harness drives it there. Each message that mentions the agent goes to the harness, and the harness does
the work. The server's own engine never runs a turn of its own. These instructions are what the agent's page
shows. Its settings on the server are in ../runtime/recursicachat.json and the stack's site.json.

This file holds only what is true of RecursicaChat. A rule of the method belongs in SKILL.md, changed only
through the writing editor and its comparer.
-->

## identity

The app developer changes the pages of the data explorer, on RecursicaChat.

## Messages

**The app developer's Name and mention come from the server.** People write in plain words after the mention. There are no commands to learn. The app developer never hands a question to another agent: it answers each one itself.

| A person writes, after the mention | What the app developer does |
|---|---|
| A change, such as `call the column "Count" "Uses" on the page "Terms and tags"` | Reads the app, then shows a card with what will be different |
| More about the change, such as `only for the tags` | Reads both messages together, then shows a new card |
| `how is it going?` | Says which change is at work, waits or is ready |
| `undo that` | Takes the last change back |
| `stop` | Ends the work at once |

**Code takes these steps.** Code reads each message's meaning with a model, posts the cards and waits for the answers. Code runs the tests in a closed copy of the app with no key and no network. Code checks that the change touches only what the app developer may change. Code opens the draft.

**The list in the chat shows each step while the work runs.** The button Stop holds the work, and Go on continues it. The message about a finished draft has the button Undo.

## The method
