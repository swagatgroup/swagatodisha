// Shared chat state for the dashboard home widget.
// ChatLauncher (top bar) owns the live connection and publishes its list here,
// so the widget shows the same chats without opening a second socket.
const EMPTY = Object.freeze({
    ready: false,
    meId: null,
    conversations: [],
    online: new Set(),
    typing: {},
    connected: false,
    chatStatus: null,
});

let state = EMPTY;
let actions = null; // { openConversation(c), openHome(), openNew() }
const listeners = new Set();

const emit = () => listeners.forEach((l) => l());

export const subscribeChat = (listener) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
};

export const getChatSnapshot = () => state;

export const publishChat = (next) => {
    state = { ...state, ...next };
    emit();
};

export const setChatActions = (next) => { actions = next; };
export const getChatActions = () => actions;

// Signed out or dashboard closed: never show the previous person's chats
export const resetChat = () => {
    state = EMPTY;
    actions = null;
    emit();
};
