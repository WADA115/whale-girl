# Gateway adapter seam

This release deliberately contains no QQ/OneBot implementation.
The UI hides QQ/group/SnowLuma controls.

To connect your own protocol, replace or implement:

```text
src/gateway/onebot.js
```

Required methods:

```text
start()
close()
normalize(payload)
isSelf(message)
sendText(kind, id, text)
sendMessage(kind, id, segments)
getGroupHistory({ groupId, count })
getMessage(id)
getQzoneFeeds()
sendQzoneMsg()
```

Required events:

```text
message
ready
status
sent
```

The local API `/api/local/chat` works without any gateway.
Do not add SnowLuma to this package.
