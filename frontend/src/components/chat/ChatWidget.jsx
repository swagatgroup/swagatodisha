import { useSyncExternalStore } from 'react';
import { ChatBubbleLeftRightIcon, PencilSquareIcon, ArrowsPointingOutIcon } from '@heroicons/react/24/outline';
import { Avatar, ROLE_LABEL, formatTime } from './ChatThread';
import { subscribeChat, getChatSnapshot, getChatActions } from './chatWidgetStore';

const previewOf = (m, meId, isGroup) => {
    if (!m) return '';
    if (m.deleted) return '🚫 This message was deleted';
    if (m.system) return m.text;
    const body = m.text || (m.mediaType === 'image' ? '📷 Photo' : '📎 File');
    if (!isGroup) return m.sender === meId ? `You: ${body}` : body;
    return `${m.sender === meId ? 'You' : (m.senderName || '').split(' ')[0]}: ${body}`;
};

// Always-on chat card for the dashboard home, like a messaging widget on a phone home screen.
// Reads the live list from the top-bar chat; tapping a chat opens it in the chat drawer.
const ChatWidget = ({ className = '' }) => {
    const { ready, meId, conversations, online, typing, connected, chatStatus } = useSyncExternalStore(subscribeChat, getChatSnapshot);
    const act = (name, arg) => getChatActions()?.[name]?.(arg);
    const totalUnread = conversations.reduce((sum, c) => sum + (c.unread || 0), 0);

    return (
        <section
            className={`flex h-[360px] flex-col overflow-hidden rounded-xl border border-gray-100 bg-white shadow-sm dark:border-gray-700 dark:bg-[#122048] ${className}`}
            aria-label="Messages"
        >
            <div className="flex items-center justify-between gap-2 border-b border-gray-100 px-4 py-3 dark:border-gray-700">
                <div className="flex min-w-0 items-center gap-2">
                    <ChatBubbleLeftRightIcon className="h-5 w-5 shrink-0 text-[#0E1A3D] dark:text-[#BEC6F5]" aria-hidden="true" />
                    <h3 className="truncate text-sm font-semibold text-gray-900 dark:text-white">Messages</h3>
                    {totalUnread > 0 && (
                        <span className="flex h-5 min-w-[20px] items-center justify-center rounded-full bg-green-600 px-1.5 text-[11px] font-bold text-white">
                            {totalUnread > 99 ? '99+' : totalUnread}
                        </span>
                    )}
                    <span
                        className={`h-2 w-2 shrink-0 rounded-full ${connected ? 'bg-green-500' : 'bg-gray-300 dark:bg-gray-500'}`}
                        title={connected ? 'Live' : 'Connecting…'}
                        aria-label={connected ? 'Live' : 'Connecting'}
                    />
                </div>
                <div className="flex shrink-0 items-center gap-1">
                    <button type="button" onClick={() => act('openNew')} className="rounded-full p-2 text-gray-500 hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-white/10" aria-label="Start a new chat" title="New chat">
                        <PencilSquareIcon className="h-4 w-4" />
                    </button>
                    <button type="button" onClick={() => act('openHome')} className="rounded-full p-2 text-gray-500 hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-white/10" aria-label="Open all messages" title="Open messages">
                        <ArrowsPointingOutIcon className="h-4 w-4" />
                    </button>
                </div>
            </div>

            {chatStatus?.scope === 'all' && (
                <p className="bg-red-50 px-4 py-1.5 text-xs text-red-700 dark:bg-red-900/20 dark:text-red-300">Your chat access has been suspended by the admin.</p>
            )}

            <div className="min-h-0 flex-1 overflow-y-auto" aria-live="polite">
                {!ready ? (
                    <p className="px-6 py-12 text-center text-sm text-gray-500 dark:text-gray-300">Loading your chats…</p>
                ) : !conversations.length ? (
                    <div className="flex h-full flex-col items-center justify-center px-6 text-center">
                        <p className="text-sm font-semibold text-gray-900 dark:text-white">Your chats show up here</p>
                        <p className="mt-1 text-xs text-gray-500 dark:text-gray-300">Message your Swagat team directly and see every reply right on your dashboard.</p>
                        <button type="button" onClick={() => act('openNew')} className="mt-4 inline-flex min-h-10 items-center gap-2 rounded-full bg-[#0E1A3D] px-4 text-sm font-semibold text-white">
                            <PencilSquareIcon className="h-4 w-4" /> Start a chat
                        </button>
                    </div>
                ) : (
                    <ul className="divide-y divide-gray-100 dark:divide-gray-700">
                        {conversations.map((c) => (
                            <li key={c.id}>
                                <button type="button" onClick={() => act('openConversation', c)} className="flex w-full items-start gap-3 px-4 py-2.5 text-left hover:bg-gray-50 dark:hover:bg-white/5">
                                    <Avatar name={c.other?.name} online={!c.isGroup && online.has(c.other?.id)} group={c.isGroup} size="h-9 w-9" />
                                    <div className="min-w-0 flex-1">
                                        <div className="flex items-baseline justify-between gap-2">
                                            <p className={`truncate text-sm text-gray-900 dark:text-white ${c.unread > 0 ? 'font-bold' : 'font-semibold'}`}>{c.other?.name || 'Chat'}</p>
                                            {c.lastMessageAt && <span className={`shrink-0 text-[11px] ${c.unread > 0 ? 'font-semibold text-green-600' : 'text-gray-400'}`}>{formatTime(c.lastMessageAt)}</span>}
                                        </div>
                                        <div className="flex items-start justify-between gap-2">
                                            <p className={`line-clamp-2 break-words text-xs ${c.unread > 0 ? 'text-gray-800 dark:text-gray-100' : 'text-gray-500 dark:text-gray-300'}`}>
                                                {typing[c.id]
                                                    ? <span className="text-green-600">{c.isGroup ? `${typing[c.id].split(' ')[0]} is typing…` : 'typing…'}</span>
                                                    : previewOf(c.lastMessage, meId, c.isGroup) || (c.isGroup ? `${c.participants?.length || 0} people` : ROLE_LABEL[c.other?.role] || '')}
                                            </p>
                                            {c.unread > 0 && (
                                                <span className="mt-0.5 flex h-5 min-w-[20px] shrink-0 items-center justify-center rounded-full bg-green-600 px-1.5 text-[11px] font-bold text-white">{c.unread}</span>
                                            )}
                                        </div>
                                    </div>
                                </button>
                            </li>
                        ))}
                    </ul>
                )}
            </div>
        </section>
    );
};

export default ChatWidget;
