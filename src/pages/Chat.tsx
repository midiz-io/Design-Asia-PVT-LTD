import { useState, useEffect, useRef } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle, CardFooter } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { MaterialIcon } from '@/components/ui/material-icon';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { ScrollArea } from '@/components/ui/scroll-area';
import Layout from '@/components/Layout';
import Alert from '@/utils/alert';
import { useChatUsers, useChatMessages, UserWithUnread } from '@/hooks/useChat';
import { ChatSkeleton } from '@/components/skeletons/ChatSkeleton';
import { usePermissions } from '@/contexts/PermissionContext';
import { useNavigate } from 'react-router-dom';
import { cn } from '@/lib/utils';

const Chat = () => {
  const [selectedUser, setSelectedUser] = useState<UserWithUnread | null>(null);
  const [newMessage, setNewMessage] = useState('');
  const [searchTerm, setSearchTerm] = useState('');
  const { user } = useAuth();
  const { hasAccess, canEdit, loading: permissionsLoading } = usePermissions();
  const navigate = useNavigate();
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const scrollAreaRef = useRef<HTMLDivElement>(null);

  const { users = [], isLoading: usersLoading } = useChatUsers();
  const { messages = [], sendMessage } = useChatMessages(selectedUser?.id || null);

  useEffect(() => {
    if (user && !permissionsLoading && !hasAccess('chat')) {
      Alert.error('Access Denied', 'You do not have permission to access Chat');
      navigate('/dashboard');
    }
  }, [user, permissionsLoading, hasAccess, navigate]);

  useEffect(() => {
    scrollToBottom();
  }, [messages]);

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  };

  const handleSendMessage = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!selectedUser || !newMessage.trim()) return;
    if (!canEdit('chat')) {
      Alert.error('Permission Denied', 'You have view-only access to Chat');
      return;
    }

    const success = await sendMessage(newMessage);
    if (success) {
      setNewMessage('');
      scrollToBottom();
    } else {
      Alert.error('Error', 'Failed to send message');
    }
  };

  const formatTime = (timestamp: string) => {
    const date = new Date(timestamp);
    const now = new Date();
    const diffInHours = (now.getTime() - date.getTime()) / (1000 * 60 * 60);

    if (diffInHours < 24) {
      return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    } else if (diffInHours < 48) {
      return 'Yesterday';
    } else {
      return date.toLocaleDateString([], { month: 'short', day: 'numeric' });
    }
  };

  const filteredUsers = (users || []).filter(
    (u) =>
      u.full_name.toLowerCase().includes(searchTerm.toLowerCase()) ||
      u.email.toLowerCase().includes(searchTerm.toLowerCase()),
  );

  const totalUnread = (users || []).reduce((sum, u) => sum + (u.unreadCount || 0), 0);

  if (usersLoading) {
    return <ChatSkeleton />;
  }

  return (
    <Layout>
      <div className="h-[calc(100dvh-168px)] md:h-[calc(100dvh-132px)] flex flex-col gap-3 sm:gap-4">
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2 shrink-0">
          <div>
            <h1 className="text-2xl sm:text-3xl font-bold">Team Chat</h1>
            <p className="text-sm text-muted-foreground">
              Real-time messaging with team members
              {totalUnread > 0 && ` • ${totalUnread} unread`}
            </p>
          </div>
        </div>

        <div data-tour="chat-panel" className="flex-1 min-h-0 grid grid-cols-1 md:grid-cols-3 gap-4">
          {/* Contacts Sidebar — hidden on mobile when a conversation is active */}
          <Card
            className={cn(
              'md:col-span-1 flex flex-col h-full min-w-0 overflow-hidden',
              selectedUser ? 'hidden md:flex' : 'flex',
            )}
          >
            <CardHeader className="p-4 pb-3 border-b border-border/70">
              <CardTitle className="flex items-center justify-between text-lg">
                <span>Contacts</span>
                <Badge variant="secondary">{filteredUsers.length}</Badge>
              </CardTitle>
              <div className="pt-2">
                <div className="relative">
                  <MaterialIcon
                    name="search"
                    size={19}
                    className="absolute left-3.5 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none"
                  />
                  <Input
                    placeholder="Search contacts..."
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    className="pl-10 rounded-full bg-surface-container border-transparent focus-visible:bg-card"
                  />
                </div>
              </div>
            </CardHeader>
            <CardContent className="flex-1 min-h-0 overflow-hidden p-0">
              <div className="h-full overflow-y-auto overflow-x-hidden custom-scrollbar">
                <div className="space-y-1 p-2.5">
                  {filteredUsers.length === 0 ? (
                    <div className="text-center py-10 px-4">
                      <MaterialIcon name="forum" size={40} className="text-muted-foreground/50 mx-auto mb-2" />
                      <p className="text-sm text-muted-foreground">No contacts found</p>
                    </div>
                  ) : (
                    filteredUsers.map((profile) => {
                      const active = selectedUser?.id === profile.id;
                      return (
                        <button
                          type="button"
                          key={profile.id}
                          onClick={() => setSelectedUser(profile)}
                          className={cn(
                            'w-full max-w-full overflow-hidden flex items-center gap-3 p-3 rounded-2xl text-left transition-all',
                            active
                              ? 'bg-primary-container text-primary-on-container'
                              : 'hover:bg-surface-container text-foreground',
                          )}
                        >
                          <div className="relative shrink-0">
                            <Avatar className="h-10 w-10">
                              <AvatarFallback className="bg-primary text-primary-foreground font-display font-semibold">
                                {profile.full_name.charAt(0).toUpperCase()}
                              </AvatarFallback>
                            </Avatar>
                            {profile.unreadCount > 0 && (
                              <span className="absolute -top-0.5 -right-0.5 h-3 w-3 rounded-full bg-destructive ring-2 ring-card" />
                            )}
                          </div>
                          <div className="flex-1 min-w-0 overflow-hidden">
                            <div className="flex items-center justify-between gap-2 min-w-0">
                              <p className="font-semibold text-sm truncate flex-1 min-w-0">{profile.full_name}</p>
                              {profile.lastMessageTime && (
                                <span className="text-xs text-muted-foreground shrink-0 whitespace-nowrap">
                                  {formatTime(profile.lastMessageTime)}
                                </span>
                              )}
                            </div>
                            <div className="flex items-center justify-between gap-2 mt-0.5 min-w-0">
                              <p className="text-xs text-muted-foreground truncate flex-1 min-w-0">
                                {profile.lastMessage || profile.email}
                              </p>
                              {profile.unreadCount > 0 && (
                                <Badge variant="destructive" className="h-5 min-w-5 px-1.5 justify-center text-[11px] shrink-0">
                                  {profile.unreadCount}
                                </Badge>
                              )}
                            </div>
                          </div>
                        </button>
                      );
                    })
                  )}
                </div>
              </div>
            </CardContent>
          </Card>

          {/* Chat Area — shown full-width on mobile when a contact is selected */}
          <Card
            className={cn(
              'md:col-span-2 flex flex-col h-full overflow-hidden',
              selectedUser ? 'flex' : 'hidden md:flex',
            )}
          >
            <CardHeader className="p-4 border-b border-border/70 shrink-0">
              {selectedUser ? (
                <div className="flex items-center gap-3">
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="md:hidden h-9 w-9 rounded-full shrink-0"
                    onClick={() => setSelectedUser(null)}
                    aria-label="Back to contacts"
                  >
                    <MaterialIcon name="arrow_back" size={22} />
                  </Button>
                  <Avatar className="h-10 w-10 shrink-0">
                    <AvatarFallback className="bg-primary text-primary-foreground font-display font-semibold">
                      {selectedUser.full_name.charAt(0).toUpperCase()}
                    </AvatarFallback>
                  </Avatar>
                  <div className="min-w-0">
                    <CardTitle className="text-base sm:text-lg truncate">{selectedUser.full_name}</CardTitle>
                    <p className="text-xs sm:text-sm text-muted-foreground truncate">{selectedUser.email}</p>
                  </div>
                </div>
              ) : (
                <CardTitle className="text-lg">Select a conversation</CardTitle>
              )}
            </CardHeader>
            <CardContent className="flex-1 min-h-0 flex flex-col p-0">
              {selectedUser ? (
                <>
                  <ScrollArea className="flex-1 p-4" ref={scrollAreaRef}>
                    {messages.length === 0 ? (
                      <div className="flex flex-col items-center justify-center h-full py-12 text-muted-foreground">
                        <MaterialIcon name="chat_bubble_outline" size={48} className="mb-3 opacity-40" />
                        <p className="text-base font-medium text-foreground">No messages yet</p>
                        <p className="text-sm">Start the conversation below</p>
                      </div>
                    ) : (
                      <div className="space-y-3.5">
                        {messages.map((msg, index) => {
                          const isOwn = msg.sender_id === user?.id;
                          const showTimestamp =
                            index === 0 ||
                            new Date(messages[index - 1].created_at).getTime() <
                              new Date(msg.created_at).getTime() - 300000;

                          return (
                            <div key={msg.id}>
                              {showTimestamp && (
                                <div className="text-center my-4">
                                  <span className="text-xs text-muted-foreground bg-surface-container px-3 py-1 rounded-full">
                                    {formatTime(msg.created_at)}
                                  </span>
                                </div>
                              )}
                              <div className={`flex ${isOwn ? 'justify-end' : 'justify-start'}`}>
                                <div
                                  className={`flex items-end gap-2 max-w-[85%] sm:max-w-[75%] ${
                                    isOwn ? 'flex-row-reverse' : 'flex-row'
                                  }`}
                                >
                                  <Avatar className="w-8 h-8 shrink-0 hidden sm:flex">
                                    <AvatarFallback
                                      className={`text-xs font-semibold ${
                                        isOwn ? 'bg-primary text-primary-foreground' : 'bg-surface-container text-foreground'
                                      }`}
                                    >
                                      {isOwn
                                        ? user?.email?.charAt(0).toUpperCase()
                                        : selectedUser.full_name.charAt(0).toUpperCase()}
                                    </AvatarFallback>
                                  </Avatar>
                                  <div
                                    className={cn(
                                      'px-4 py-2.5 rounded-2xl text-sm leading-relaxed',
                                      isOwn
                                        ? 'bg-primary text-primary-foreground rounded-br-sm'
                                        : 'bg-surface-container text-foreground rounded-bl-sm',
                                    )}
                                  >
                                    <p className="break-words">{msg.message}</p>
                                    <div
                                      className={`flex items-center gap-1 mt-1 ${
                                        isOwn ? 'justify-end' : 'justify-start'
                                      }`}
                                    >
                                      <span className="text-[11px] opacity-75">
                                        {new Date(msg.created_at).toLocaleTimeString([], {
                                          hour: '2-digit',
                                          minute: '2-digit',
                                        })}
                                      </span>
                                      {isOwn && (
                                        <MaterialIcon
                                          name={msg.is_read ? 'done_all' : 'done'}
                                          size={14}
                                          className="opacity-80"
                                        />
                                      )}
                                    </div>
                                  </div>
                                </div>
                              </div>
                            </div>
                          );
                        })}
                        <div ref={messagesEndRef} />
                      </div>
                    )}
                  </ScrollArea>
                  <CardFooter className="border-t border-border/70 p-3 sm:p-4 shrink-0">
                    <form onSubmit={handleSendMessage} className="flex w-full items-center gap-2">
                      <Input
                        value={newMessage}
                        onChange={(e) => setNewMessage(e.target.value)}
                        placeholder={`Message ${selectedUser.full_name}...`}
                        disabled={!selectedUser}
                        className="rounded-full bg-surface-container border-transparent focus-visible:bg-card"
                      />
                      <Button
                        type="submit"
                        disabled={!newMessage.trim() || !selectedUser}
                        className="shrink-0 px-4 sm:px-5"
                      >
                        <MaterialIcon name="send" size={18} />
                        <span className="hidden sm:inline">Send</span>
                      </Button>
                    </form>
                  </CardFooter>
                </>
              ) : (
                <div className="flex-1 flex items-center justify-center text-muted-foreground p-6">
                  <div className="text-center space-y-2">
                    <div className="inline-flex h-16 w-16 items-center justify-center rounded-3xl bg-primary-container text-primary mx-auto">
                      <MaterialIcon name="forum" size={34} filled />
                    </div>
                    <p className="font-display text-lg font-semibold text-foreground">Team Chat</p>
                    <p className="text-sm max-w-xs mx-auto">
                      Select a colleague from your contacts list to start a real-time conversation.
                    </p>
                  </div>
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </Layout>
  );
};

export default Chat;
