# Family Ask: what the Ask engine must do

Family members can use Ask only after `uttaram-backend` supports the rules below.
Until then the gateway throws the engine's answer away and shows "Ask isn't ready for
family yet". Your own Ask is not affected.

The reason: the engine reads your `PROFILE.md` for every question. Without this change
it would answer your family as if they were you, with your details.

## The request

For a family member, `POST /api/search` carries these fields:

```json
{
  "profileSource": "request",
  "userProfile": { "name": "Priya", "location": "Chennai", "aboutMe": "Vegetarian" },
  "enableMemories": false
}
```

Your own requests have no `profileSource`. Nothing changes for them.

## The rules

When `profileSource` is `"request"`:

1. Use `userProfile` as the only profile. Any of its fields can be empty.
2. Do not read `PROFILE.md`, or anything else about the owner.
3. Do not read or write memories.
4. Do not reuse a cached answer that was made with another profile.
5. Send the response header `X-Ask-Profile: request`.

Send the header only from the code that applies rules 1 to 4. It is how the gateway knows
they were followed; it is not a version number.

## How to check it

Put a word that appears nowhere else in `PROFILE.md`, then ask "What do you know about me?":

- with the request above, the answer must not contain the word, and the header is there
- without `profileSource`, everything works as before, and the header is not there
