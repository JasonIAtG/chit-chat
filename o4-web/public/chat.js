    const markdown = window.markdownit({ html: false, breaks: true });
    markdown.renderer.rules.link_open = (tokens, index, options, env, renderer) => {
        tokens[index].attrSet("target", "_blank");
        tokens[index].attrSet("rel", "noopener noreferrer");
        return renderer.renderToken(tokens, index, options);
    };
    markdown.renderer.rules.image = (tokens, index) =>
        markdown.utils.escapeHtml(tokens[index].content);

    /* DOM element references */
    const login = document.getElementById("login");
    const usernameInput = document.getElementById("username");
    const joinButton = document.getElementById("join");
    const usernameCounter = document.getElementById("usernameCounter");
    const loginError = document.getElementById("loginError");
    const usernameTakenDialog = document.getElementById("usernameTakenDialog");
    const usernameTakenName = document.getElementById("usernameTakenName");

    const messages = document.getElementById("messages");
    const form = document.getElementById("messageForm");
    const messageInput = document.getElementById("messageInput");
    const messageUsername =
        document.getElementById("messageUsername");
    const sendButton = document.getElementById("sendButton");
    const privateMessageButton =
        document.getElementById("privateMessageButton");
    const userListPopup =
        document.getElementById("userListPopup");
    const privateInputOverlay =
        document.getElementById("privateInputOverlay");
    const privatePrefix =
        document.getElementById("privatePrefix");
    const privatePlaceholder =
        document.getElementById("privatePlaceholder");
    const replyPreview =
        document.getElementById("replyPreview");
    const replyPreviewText =
        document.getElementById("replyPreviewText");
    const closeReplyPreview =
        document.getElementById("closeReplyPreview");
    const status = document.getElementById("status");

    const channelsContainer = document.getElementById("channels");
    const newChannelInput = document.getElementById("newChannel");
    const channelCounter = document.getElementById("channelCounter");
    const switchChannelButton = document.getElementById("switchChannel");
    const channelTitle = document.getElementById("channelTitle");
    const themeToggle = document.getElementById("themeToggle");
    const exitButton = document.getElementById("exitButton");
    const languageSelect = document.getElementById("languageSelect");

    privateMessageButton.addEventListener("click", () => {
        const isOpen = privateMessageButton.classList.contains("open");
        if (isOpen) {
            closeUserList();
            return;
        }

        if (socket && socket.readyState === WebSocket.OPEN) {
            socket.send(JSON.stringify({ type: 5 }));
        }

        userListPopup.hidden = false;
        userListPopup.classList.add("open");
        privateMessageButton.classList.add("open");
    });
    let socket;
    let username;
    let loginPending = false;
    let currentChannel = "main";
    let switchingChannel = false;
    let privateRecipient = null;
    let channelUsers = [];
    let replyToMessage = null;
    const messagesById = new Map();
    const pendingReplyPreviews = new Map();
    let language = localStorage.getItem("chitchat-language") === "fi" ? "fi" : "en";

    function translate(key, values = {}) {
        return translations[language][key].replace(/\{(\w+)\}/g, (match, name) =>
            Object.prototype.hasOwnProperty.call(values, name) ? values[name] : match
        );
    }

    function setTranslatedText(element, key) {
        element.dataset.i18n = key;
        element.textContent = translate(key);
    }

    function setServerError(element, error) {
        const key = Object.prototype.hasOwnProperty.call(serverErrorKeys, error)
            ? serverErrorKeys[error]
            : null;
        if (key) {
            setTranslatedText(element, key);
        } else {
            delete element.dataset.i18n;
            element.textContent = error;
        }
    }

    function updateMessagePlaceholder() {
        messageInput.placeholder = privateRecipient
            ? ""
            : replyToMessage
                ? translate("replyTo", { sender: replyToMessage.sender })
                : translate("messagePlaceholder");
    }

    function applyLanguage() {
        document.documentElement.lang = language;
        languageSelect.value = language;
        document.querySelectorAll("[data-i18n]").forEach(element => {
            element.textContent = translate(element.dataset.i18n);
        });
        document.querySelectorAll("[data-i18n-placeholder]").forEach(element => {
            element.placeholder = translate(element.dataset.i18nPlaceholder);
        });
        document.querySelectorAll("[data-i18n-alt]").forEach(element => {
            element.alt = translate(element.dataset.i18nAlt);
        });
        document.querySelectorAll("[data-i18n-aria-label]").forEach(element => {
            element.setAttribute("aria-label", translate(element.dataset.i18nAriaLabel, {
                sender: element.dataset.sender
            }));
        });
        themeToggle.setAttribute("aria-label", translate(
            document.body.classList.contains("light-theme") ? "darkTheme" : "lightTheme"
        ));
        updateMessagePlaceholder();
    }

    languageSelect.addEventListener("change", () => {
        language = languageSelect.value;
        localStorage.setItem("chitchat-language", language);
        applyLanguage();
    });

    function createMessageId() {
        if (
            window.crypto &&
            typeof window.crypto.randomUUID === "function"
        ) {
            return window.crypto.randomUUID();
        }
        return `message-${Date.now()}-${Math.random().toString(16).slice(2)}`;
    }

    /* Applying the selected color theme */
    function applyTheme(theme) {
        const isLight = theme === "light";
        document.body.classList.toggle("light-theme", isLight);
        themeToggle.setAttribute(
            "aria-label",
            translate(isLight ? "darkTheme" : "lightTheme")
        );
        localStorage.setItem("chitchat-theme", theme);
    }

    const savedTheme = localStorage.getItem("chitchat-theme");
    applyTheme(savedTheme === "light" ? "light" : "dark");
    applyLanguage();

    themeToggle.addEventListener("click", () => {
        const nextTheme =
            document.body.classList.contains("light-theme") ? "dark" : "light";
        applyTheme(nextTheme);
    });

    /* Enable join button only for valid username length */
    function updateJoinButton() {
        const value = usernameInput.value.trim();
        usernameCounter.textContent =
            `${usernameInput.value.length}/20`;
        usernameCounter.classList.toggle(
            "hidden-counter",
            usernameInput.value.length === 0
        );
        joinButton.disabled =
            loginPending ||
            value.length < 1 ||
            value.length > 20;
    }

    usernameInput.addEventListener("input", updateJoinButton);
    usernameTakenDialog.addEventListener("close", () => usernameInput.focus());
    updateJoinButton();

    /* Enable channel join button only when channel name is valid */
    function updateSwitchChannelButton() {
        const value = newChannelInput.value.trim();

        channelCounter.textContent =
            `${newChannelInput.value.length}/${newChannelInput.maxLength}`;
        channelCounter.classList.toggle(
            "hidden-counter",
            newChannelInput.value.length === 0
        );

        switchChannelButton.disabled =
            !socket ||
            socket.readyState !== WebSocket.OPEN ||
            switchingChannel ||
            value.length < 1 ||
            value.length > 15;
    }

    newChannelInput.addEventListener(
        "input",
        updateSwitchChannelButton
    );

    updateSwitchChannelButton();

    /* Update send button state based on message text */
    function updateSendButton() {
        const isEmpty = messageInput.value.trim().length === 0;
        sendButton.classList.toggle("empty-message", isEmpty);
        sendButton.disabled = isEmpty;
    }

    messageInput.addEventListener("input", updateSendButton);
    updateSendButton();

    /* Show and hide active user list */
    function closeUserList() {
        userListPopup.hidden = true;
        userListPopup.classList.remove("open");
        privateMessageButton.classList.remove("open");
    }

    /* Reset chat input and send button to normal mode */
    function resetPrivateMessageMode() {
        privateRecipient = null;
        privateInputOverlay.classList.add("hidden");
        privatePrefix.textContent = "";
        privatePlaceholder.hidden = false;
        messageInput.style.paddingLeft = "";
        updateMessagePlaceholder();
        messageInput.style.color = "";
        sendButton.classList.remove("private-mode");
        updateSendButton();
        clearMessageReply();
    }

    /* Start a reply to one chat message */
    function startMessageReply(messageId, sender, text) {
        replyToMessage = {
            id: messageId,
            sender,
            text
        };
        updateMessagePlaceholder();
        replyPreviewText.textContent =
            `${sender}: ${text.length > 80 ? text.substring(0, 80) + "..." : text}`;
        replyPreview.classList.add("open");
        if (privateRecipient) {
            privatePlaceholder.hidden = false;
        }
        messageInput.focus();
    }

    /* Clear reply preview */
    function clearMessageReply() {
        replyToMessage = null;
        replyPreview.classList.remove("open");
        updateMessagePlaceholder();
    }

    closeReplyPreview.addEventListener("click", () => {
        clearMessageReply();
        messageInput.focus();
    });

    /* Enter private message mode */
    function setPrivateRecipient(user) {
        privateRecipient = user;
        messageInput.value = "";
        messageInput.placeholder = "";
        privatePrefix.textContent = `@${user} `;
        privateInputOverlay.classList.remove("hidden");
        const prefixWidth = privatePrefix.offsetWidth || 70;
        messageInput.style.paddingLeft =
            `calc(var(--message-input-left-padding) + ${prefixWidth}px)`;
        privatePlaceholder.hidden = false;
        
        messageInput.style.color = "";
        sendButton.classList.add("private-mode");
        sendButton.disabled = false;
        sendButton.classList.remove("empty-message");
        messageInput.focus();
        closeUserList();
    }

    /* Return from private mode when the recipient prefix is removed */
    messageInput.addEventListener("input", () => {
        if (privateRecipient) {
            privatePlaceholder.hidden =
                messageInput.value.length > 0;
        }
        updateSendButton();
    });
    // Handle keydown events for message input 
    // (Enter to submit, Backspace to cancel reply/private mode)
    // Started to annoy to have to manually click the send button for each message
    messageInput.addEventListener("keydown", event => {
        if (
            event.key === "Enter"
            && !event.shiftKey
            && !event.ctrlKey
            && !event.altKey
            && !event.metaKey
            && !event.isComposing
        ) {
            event.preventDefault();
            if (!event.repeat) {
                form.requestSubmit();
            }
            return;
        }

        if (
            event.key === "Backspace"
            && privateRecipient
            && messageInput.value.length === 0
        ) {
            resetPrivateMessageMode();
            event.preventDefault();
        }

        if (
            event.key === "Backspace"
            && replyToMessage
            && messageInput.value.length === 0
            && !privateRecipient
        ) {
            clearMessageReply();
            event.preventDefault();
        }
    });

    /* Render active users as private message recipients */
    function renderUsers(users) {
        userListPopup.innerHTML = "";

        const searchInput = document.createElement("input");
        searchInput.type = "text";
        searchInput.className = "user-list-search";
        searchInput.dataset.i18nPlaceholder = "searchUsers";
        searchInput.placeholder = translate("searchUsers");
        userListPopup.appendChild(searchInput);

        const channelTitle = document.createElement("div");
        channelTitle.className = "user-list-section";
        setTranslatedText(channelTitle, "usersOnChannel");
        userListPopup.appendChild(channelTitle);

        channelUsers
            .filter(user => user !== username)
            .forEach(user => {
                const button = document.createElement("button");
                button.type = "button";
                button.className = "user-list-button";
                button.textContent = user;
                button.addEventListener("click", () => {
                    setPrivateRecipient(user);
                });
                userListPopup.appendChild(button);
            });

        const serverTitle = document.createElement("div");
        serverTitle.className = "user-list-section";
        setTranslatedText(serverTitle, "usersOnServer");
        userListPopup.appendChild(serverTitle);

        users
            .filter(user => user !== username)
            .filter(user => !channelUsers.includes(user))
            .forEach(user => {
                const button = document.createElement("button");
                button.type = "button";
                button.className = "user-list-button";
                button.textContent = user;
                button.addEventListener("click", () => {
                    setPrivateRecipient(user);
                });
                userListPopup.appendChild(button);
            });
    }

    /* Filter active user names from the popup search field */
    userListPopup.addEventListener("input", event => {
        if (!event.target.matches(".user-list-search")) {
            return;
        }

        const query = event.target.value.trim().toLocaleLowerCase();
        userListPopup
            .querySelectorAll(".user-list-button")
            .forEach(button => {
                button.hidden =
                    query.length > 0 &&
                    !button.textContent
                        .toLocaleLowerCase()
                        .includes(query);
            });

        userListPopup
            .querySelectorAll(".user-list-section")
            .forEach(section => {
                let nextElement = section.nextElementSibling;
                let hasVisibleUser = false;

                while (
                    nextElement &&
                    !nextElement.classList.contains("user-list-section")
                ) {
                    if (
                        nextElement.classList.contains("user-list-button") &&
                        !nextElement.hidden
                    ) {
                        hasVisibleUser = true;
                        break;
                    }
                    nextElement = nextElement.nextElementSibling;
                }

                section.hidden = query.length > 0 && !hasVisibleUser;
            });
    });

    function renderMessageReply(preview, original) {
        const header = document.createElement("span");
        header.className = "message-reply-header";

        const sender = document.createElement("span");
        sender.className = "message-reply-sender";
        if (original) {
            sender.textContent = original.sender;
        } else {
            setTranslatedText(sender, "originalUnavailable");
        }
        header.appendChild(sender);

        if (original) {
            const time = document.createElement("span");
            time.className = "message-reply-time";
            time.textContent = original.time;
            header.appendChild(time);
        }

        const text = document.createElement("span");
        text.className = "message-reply-text";
        text.textContent = original ? original.text : "";
        preview.replaceChildren(header, text);
    }

    /* Add message to the chat view */
    function addMessage(
        sender,
        text,
        isPrivateMessage = false,
        sentTime = null,
        messageId = createMessageId(),
        recipient = null,
        inReplyTo = null
    ) {
        const box = document.createElement("div");
        box.dataset.messageId = messageId;

        box.className =
            "message" + (sender === username ? " mine" : "");
        if (isPrivateMessage) {
            box.classList.add("private-message");
        }

        const senderColumn = document.createElement("div");
        senderColumn.className = "message-sender-column";

        const name = document.createElement("div");
        name.className = "sender";
        name.textContent = sender;

        const time = document.createElement("span");
        time.className = "message-time";
        // Use current date if sentTime is not provided
        // Had some issues with invalid dates, so we must check for NaN
        const messageDate = sentTime == null ? new Date() : new Date(sentTime);
        time.textContent = Number.isNaN(messageDate.getTime())
            ? ""
            : messageDate.toLocaleTimeString("fi-FI", {
                hour: "2-digit",
                minute: "2-digit",
                hour12: false
            });

        senderColumn.append(name, time);
        if (isPrivateMessage && sender === username && recipient) {
            const recipientTag = document.createElement("span");
            recipientTag.className = "private-recipient-tag";
            recipientTag.textContent = `@${recipient}`;
            senderColumn.append(recipientTag);
        }

        const content = document.createElement("div");
        content.className = "message-text";
        content.innerHTML = markdown.render(text);

        if (inReplyTo) {
            const preview = document.createElement("div");
            preview.className = "message-reply";
            const original = messagesById.get(inReplyTo);
            renderMessageReply(preview, original);
            if (!original) {
                if (!pendingReplyPreviews.has(inReplyTo)) {
                    pendingReplyPreviews.set(inReplyTo, []);
                }
                pendingReplyPreviews.get(inReplyTo).push(preview);
            }
            box.appendChild(preview);
        }

        box.appendChild(senderColumn);
        box.appendChild(content);
        if (!isPrivateMessage) {
            box.tabIndex = 0;
            box.setAttribute("role", "group");
            box.dataset.i18nAriaLabel = "messageReplyLabel";
            box.dataset.sender = sender;
            box.setAttribute("aria-label", translate("messageReplyLabel", { sender }));
            box.addEventListener("click", event => {
                if (!event.target.closest("a")) {
                    startMessageReply(messageId, sender, text);
                }
            });
            box.addEventListener("keydown", event => {
                if (event.target === box && (event.key === "Enter" || event.key === " ")) {
                    event.preventDefault();
                    startMessageReply(messageId, sender, text);
                }
            });
        }

        messages.appendChild(box);
        const original = { sender, text, time: time.textContent };
        messagesById.set(messageId, original);
        const pending = pendingReplyPreviews.get(messageId);
        if (pending) {
            pending.forEach(preview => renderMessageReply(preview, original));
            pendingReplyPreviews.delete(messageId);
        }
        messages.scrollTop = messages.scrollHeight;
    }

    /* Render available channel buttons */
    function renderChannels(channels) {
        channelsContainer.innerHTML = "";

        channels.forEach(channelInfo => {
            const match = channelInfo.match(/^(.+?)\s+\((\d+)\)$/);
            const channel = match ? match[1] : channelInfo;
            const count = match ? match[2] : "0";

            const button = document.createElement("button");
            button.className = "channel-button";
            button.dataset.channel = channel;

            const name = document.createElement("span");
            name.className = "channel-name";
            name.textContent = channel;

            const countElement = document.createElement("span");
            countElement.className = "channel-count";
            countElement.textContent = count;

            button.append(name, countElement);

            if (channel === currentChannel) {
                button.classList.add("active");
            }

            button.addEventListener("click", () => {
                newChannelInput.value = channel;
                updateSwitchChannelButton();
                switchChannelButton.click();
            });

            if (channel === "main") {
                channelsContainer.prepend(button);
            } else {
                channelsContainer.appendChild(button);
            }
        });
    }

    exitButton.addEventListener("click", () => {
        const connection = socket;
        socket = null;
        if (connection) {
            connection.close();
        }

        username = undefined;
        currentChannel = "main";
        channelUsers = [];
        loginPending = false;
        switchingChannel = false;
        usernameInput.value = "";
        messageUsername.textContent = "";
        newChannelInput.value = "";
        messageInput.value = "";
        channelTitle.textContent = currentChannel;
        setTranslatedText(status, "notConnected");
        status.classList.remove("connected");
        messages.replaceChildren();
        messagesById.clear();
        pendingReplyPreviews.clear();
        channelsContainer.replaceChildren();
        closeUserList();
        userListPopup.replaceChildren();
        resetPrivateMessageMode();
        replyPreviewText.textContent = "";
        loginError.textContent = "";
        delete loginError.dataset.i18n;
        loginError.hidden = true;
        messages.hidden = true;
        form.hidden = true;
        exitButton.hidden = true;
        login.hidden = false;
        updateJoinButton();
        updateSwitchChannelButton();
        usernameInput.focus();
    });

    /* Join button: validate username and connect to the WebSocket */
    joinButton.addEventListener("click", () => {
        username = usernameInput.value.trim();

        if (username.length < 1 || username.length > 20) {
            alert(translate("invalidUsername"));
            return;
        }

        const protocol =
            location.protocol === "https:" ? "wss:" : "ws:";

        const connection = new WebSocket(`${protocol}//${location.host}`);
        socket = connection;
        let loginFailureShown = false;

        loginPending = true;
        updateJoinButton();
        loginError.hidden = true;
        setTranslatedText(status, "connecting");
        status.classList.remove("connected");

        connection.addEventListener("open", () => {
            if (socket !== connection) return;
            updateSwitchChannelButton();
            connection.send(JSON.stringify({
                type: "init",
                nick: username,
                channel: currentChannel
            }));
        });

        connection.addEventListener("message", (event) => {
            if (socket !== connection) return;
            let data;

            try {
                data = JSON.parse(event.data);
            } catch {
                return;
            }

            // Receive available channels from the backend.
            if (data.type === "channels") {
                renderChannels(data.channels || []);
                return;
            }

            // Receive active users for private messaging.
            if (data.type === 5) {
                renderUsers(data.users || []);
                return;
            }

            // Successful channel change.
            if (data.type === "channelChanged") {
                currentChannel = data.channel;
                loginPending = false;
                messageUsername.textContent = username;
                login.hidden = true;
                exitButton.hidden = false;
                messages.hidden = false;
                form.hidden = false;

                // Update the active button without changing channel names.
                channelsContainer.querySelectorAll("button").forEach(button => {
                    const channel =
                        button.dataset.channel ||
                        button.querySelector(".channel-name")?.textContent ||
                        "";
                    button.classList.toggle("active", channel === currentChannel);
                });

                channelTitle.textContent = currentChannel;

                newChannelInput.value = "";
                messages.innerHTML = "";
                messagesById.clear();
                pendingReplyPreviews.clear();

                setTranslatedText(status, "connected");
                status.classList.add("connected");
                switchingChannel = false;
                updateSwitchChannelButton();
                return;
            }

            // Server error.
            if (data.type === -1) {
                const error = data.error || data.message;
                if (error) {
                    setServerError(status, error);
                } else {
                    setTranslatedText(status, "serverError");
                }
                if (!login.hidden) {
                    loginFailureShown = true;
                    if (error === "Username is already in use") {
                        usernameTakenName.textContent = username;
                        usernameTakenDialog.showModal();
                    } else {
                        if (error) {
                            setServerError(loginError, error);
                        } else {
                            setTranslatedText(loginError, "serverError");
                        }
                        loginError.hidden = false;
                    }
                    connection.close();
                }
                switchingChannel = false;
                updateSwitchChannelButton();
                return;
            }

            // Server status.
            if (data.type === 0) {
                setTranslatedText(status, "connected");
                status.classList.add("connected");
                if (typeof data.status === "string") {
                    const prefix = "Currently at channel:";
                    if (data.status.startsWith(prefix)) {
                        channelUsers = data.status
                            .substring(prefix.length)
                            .split(",")
                            .map(user => user.trim())
                            .filter(user => user.length > 0);
                    }
                }
            }

            // Incoming chat message.
            if (data.type === 1) {
                const isPrivateMessage =
                    Boolean(data.directMessageTo) &&
                    (
                        data.directMessageTo === username ||
                        data.user === username
                    );
                addMessage(
                    data.user || translate("unknown"),
                    data.message || "",
                    isPrivateMessage,
                    data.sent,
                    data.id,
                    null,
                    data.inReplyTo
                );
            }
        });

        connection.addEventListener("close", () => {
            if (socket !== connection) return;
            setTranslatedText(status, "disconnected");
            status.classList.remove("connected");
            loginPending = false;
            if (!login.hidden && !loginFailureShown) {
                setTranslatedText(loginError, "connectionClosedRetry");
                loginError.hidden = false;
            }
            updateJoinButton();
            switchingChannel = false;
            updateSwitchChannelButton();
        });

        connection.addEventListener("error", () => {
            if (socket !== connection) return;
            setTranslatedText(status, "connectionError");
            status.classList.remove("connected");
            if (!login.hidden) {
                loginFailureShown = true;
                setTranslatedText(loginError, "connectionErrorRetry");
                loginError.hidden = false;
            }
        });
    });

    /* Switch channel button */
    switchChannelButton.addEventListener("click", () => {
        const channel = newChannelInput.value.trim();

        if (channel.length < 1 || channel.length > 15) {
            alert(translate("invalidChannel"));
            return;
        }

        if (!socket || socket.readyState !== WebSocket.OPEN) {
            alert(translate("notConnectedServer"));
            return;
        }

        if (channel === currentChannel) {
            return;
        }

        switchingChannel = true;
        updateSwitchChannelButton();
        setTranslatedText(status, "switchingChannel");
        status.classList.remove("connected");
        clearMessageReply();

        socket.send(JSON.stringify({
            type: "switch",
            channel: channel
        }));
    });

    /* Message form: send chat message */
    form.addEventListener("submit", (event) => {
        event.preventDefault();

        const text = messageInput.value.trim();

        if (
            !text ||
            !socket ||
            socket.readyState !== WebSocket.OPEN
        ) {
            return;
        }

        const chatMessage = {
            type: 1,
            id: createMessageId(),
            message: text,
            user: username,
            sent: Date.now()
        };

        if (privateRecipient) {
            chatMessage.directMessageTo = privateRecipient;
        }

        if (replyToMessage) {
            chatMessage.inReplyTo = replyToMessage.id;
        }

        socket.send(JSON.stringify(chatMessage));

        // The O4 server does not echo the sender's own messages.
        addMessage(
            username,
            text,
            Boolean(privateRecipient),
            chatMessage.sent,
            chatMessage.id,
            privateRecipient,
            chatMessage.inReplyTo
        );

        messageInput.value = "";
        resetPrivateMessageMode();
        clearMessageReply();
        messageInput.focus();
    });

