const express = require('express');
const http = require('http');
const path = require('path');
const socketIo = require('socket.io');

const app = express();
const server = http.createServer(app);
const io = socketIo(server);

// توجيه الملفات الثابتة من مجلد 'public'
app.use(express.static(path.join(__dirname, 'public')));

// مسار للملفات
app.get('/', (req, res) => res.sendFile(path.join(__dirname, 'public', 'index.html')));
app.get('/lobby.html', (req, res) => res.sendFile(path.join(__dirname, 'public', 'lobby.html')));
app.get('/room.html', (req, res) => res.sendFile(path.join(__dirname, 'public', 'room.html')));


// --- متغيرات الحالة العامة للخادم ---
let players = {};
let nextPlayerId = 1;
let friendRequests = {};
let rooms = {};

// --- دوال اللعبة المساعدة ---

function createDeck() {
    const suits = ['hearts', 'diamonds', 'clubs', 'spades'];
    const ranks = ['2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A'];
    const deck = [];
    for (const suit of suits) {
        for (const rank of ranks) {
            deck.push({ rank, suit });
        }
    }
    return deck;
}

function shuffle(deck) {
    for (let i = deck.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [deck[i], deck[j]] = [deck[j], deck[i]];
    }
    return deck;
}

function dealCards(deck, players) {
    // إعادة تعيين أيدي اللاعبين
    players.forEach(player => {
        player.hand = [];
        player.money = [];
    });
    
    const numPlayers = players.length;
    let cardIndex = 0;
    const cardsPerPlayer = 12;

    while (players[0].hand.length < cardsPerPlayer) {
        for (let i = 0; i < numPlayers; i++) {
            if (cardIndex < deck.length) {
                players[i].hand.push(deck[cardIndex]);
                cardIndex++;
            }
        }
    }
    
    return deck.slice(cardIndex);
}

function isValidMove(card, pile) {
    if (pile.length === 0) {
        return true;
    }
    const topCard = pile[pile.length - 1];
    return card.suit === topCard.suit || card.rank === topCard.rank;
}

function checkForWinner(room) {
    return room.players.find(player => player.hand.length === 0 && player.money.length === 0);
}

// دالة تحديث قائمة الغرف العامة
function updatePublicRooms() {
    const publicRooms = Object.values(rooms).filter(r => !r.isPrivate);
    io.emit('update_rooms_list', publicRooms);
}

// دالة لإرسال تحديثات الغرفة للاعبين
function emitRoomUpdate(room) {
    io.to(room.id).emit('room_update', room);
}

// --- أحداث Socket.IO ---
io.on('connection', (socket) => {
    console.log('لاعب جديد متصل!');

    // تسجيل الدخول
    socket.on('player_login', (playerData) => {
        let playerId = playerData.id;
        if (!playerId) {
            playerId = nextPlayerId++;
        }
        players[socket.id] = {
            id: playerId,
            username: playerData.username,
            profilePicture: playerData.profilePicture || null,
            friends: [],
            inbox: [],
            socketId: socket.id,
            roomId: null,
            hand: [],
            money: [],
            wins: 0
        };
        console.log(`اللاعب ${playerData.username} متصل الآن بالـ ID: ${playerId}`);
        socket.emit('login_success', { id: playerId });
    });

    // عند دخول اللوبي
    socket.on('player_in_lobby', (playerData) => {
        if (!players[socket.id]) return;
        players[socket.id].username = playerData.username;
        players[socket.id].profilePicture = playerData.profilePicture;
        console.log(`اللاعب ${playerData.username} (ID: ${playerData.id}) دخل إلى صفحة التجهيز.`);

        updatePublicRooms();
    });

    // تحديث البروفايل
    socket.on('update_profile', (updatedData) => {
        if (!players[socket.id]) return;
        if (updatedData.username) players[socket.id].username = updatedData.username;
        if (updatedData.profilePicture) players[socket.id].profilePicture = updatedData.profilePicture;
        console.log(`تم تحديث بروفايل اللاعب ${players[socket.id].id}`);
    });

    // طلبات الصداقة
    socket.on('add_friend_request', (data) => {
        const fromPlayer = players[socket.id];
        const toPlayerSocket = Object.values(players).find(p => p.id == data.friendId);
        
        if (!fromPlayer || fromPlayer.id == data.friendId) {
            socket.emit('error_message', { message: 'لا يمكنك إضافة نفسك!' });
            return;
        }

        const request = {
            type: 'friend_request',
            from: { id: fromPlayer.id, username: fromPlayer.username, profilePicture: fromPlayer.profilePicture },
            timestamp: new Date()
        };

        if (toPlayerSocket) {
            io.to(toPlayerSocket.socketId).emit('new_inbox_item', request);
            socket.emit('request_sent', { success: true, message: 'تم إرسال طلب الصداقة.' });
        } else {
            if (!friendRequests[data.friendId]) friendRequests[data.friendId] = [];
            friendRequests[data.friendId].push(request);
            socket.emit('request_sent', { success: false, message: 'اللاعب غير متصل، سيتم إرسال الطلب عند اتصاله.' });
        }
    });

    // الرد على طلب الصداقة
    socket.on('friend_response', (data) => {
        const fromPlayer = players[socket.id];
        const toPlayer = Object.values(players).find(p => p.id == data.fromId);
        
        if (!fromPlayer || !toPlayer) return;
        
        if (data.accepted) {
            fromPlayer.friends.push(toPlayer);
            toPlayer.friends.push(fromPlayer);
        }
        
        const fromFriends = fromPlayer.friends.map(p => ({id: p.id, username: p.username, profilePicture: p.profilePicture}));
        socket.emit('friends_list_update', fromFriends);
        
        const toFriends = toPlayer.friends.map(p => ({id: p.id, username: p.username, profilePicture: p.profilePicture}));
        io.to(toPlayer.socketId).emit('friends_list_update', toFriends);
    });

    // --- منطق الغرف ---
    
    // إنشاء غرفة
    socket.on('create_room', (data) => {
        const creator = players[socket.id];
        if (!creator) return;

        const roomId = 'room_' + socket.id;
        rooms[roomId] = {
            id: roomId,
            ownerId: creator.id,
            isPrivate: data.isPrivate,
            players: [creator],
            gameStarted: false,
            deck: [],
            pile: [],
            currentTurnIndex: 0
        };

        creator.roomId = roomId;
        socket.join(roomId);
        console.log(`تم إنشاء الغرفة ${roomId} بواسطة اللاعب ${creator.username}`);

        socket.emit('room_created', { roomId: roomId, room: rooms[roomId] });
        emitRoomUpdate(rooms[roomId]);
        updatePublicRooms();
    });

    // الانضمام إلى غرفة
    socket.on('join_room', (data) => {
        const player = players[socket.id];
        const room = rooms[data.roomId];

        if (!player || !room) {
            socket.emit('room_join_error', { message: 'الغرفة غير موجودة.' });
            return;
        }

        player.roomId = room.id;
        room.players.push(player);
        socket.join(room.id);
        console.log(`اللاعب ${player.username} انضم إلى الغرفة ${room.id}`);

        io.to(room.id).emit('join_room_success', { roomId: room.id });
        emitRoomUpdate(room);
    });

    // طلب بيانات الغرفة عند دخول الصفحة
    socket.on('request_room_data', ({ roomId, playerId }) => {
        const room = rooms[roomId];
        if (!room) {
            socket.emit('error_message', { message: 'الغرفة غير موجودة.' });
            return;
        }
        
        const player = room.players.find(p => p.id == playerId);
        if (!player) {
          socket.emit('error_message', {message: 'أنت غير موجود في هذه الغرفة.'});
          return;
        }

        emitRoomUpdate(room);
    });

    // مغادرة الغرفة
    socket.on('leave_room', ({ roomId }) => {
        const player = players[socket.id];
        if (!player || !rooms[roomId]) return;

        const room = rooms[roomId];
        room.players = room.players.filter(p => p.id !== player.id);
        player.roomId = null;

        if (room.players.length === 0) {
            delete rooms[roomId];
            console.log(`تم حذف الغرفة ${roomId} لأنها أصبحت فارغة.`);
            updatePublicRooms();
        } else {
            if (room.ownerId === player.id) {
                room.ownerId = room.players[0].id;
                console.log(`تم تعيين ${room.players[0].username} كمالك جديد للغرفة ${room.id}`);
            }
            emitRoomUpdate(room);
        }
    });

    // طرد لاعب
    socket.on('kick_player', ({ roomId, kickedPlayerId }) => {
        const owner = players[socket.id];
        const room = rooms[roomId];

        if (!owner || !room || owner.id !== room.ownerId) {
            socket.emit('error_message', { message: 'ليس لديك صلاحية طرد هذا اللاعب.' });
            return;
        }

        const kickedPlayer = room.players.find(p => p.id == kickedPlayerId);
        if (kickedPlayer) {
            room.players = room.players.filter(p => p.id !== kickedPlayerId);
            kickedPlayer.roomId = null;
            io.to(kickedPlayer.socketId).emit('kicked_from_room');
            emitRoomUpdate(room);
            console.log(`تم طرد اللاعب ${kickedPlayer.username} من الغرفة ${roomId}`);
        }
    });

    // بدء اللعبة
    socket.on('start_game', ({ roomId }) => {
        const room = rooms[roomId];
        if (!room || room.ownerId !== players[socket.id].id || room.players.length < 2) {
            socket.emit('error_message', { message: 'ليس لديك صلاحية بدء اللعبة أو عدد اللاعبين غير كافٍ.' });
            return;
        }

        room.gameStarted = true;
        let deck = createDeck();
        deck = shuffle(deck);

        const remainingDeck = dealCards(deck, room.players);
        room.deck = remainingDeck;
        room.pile = [];
        room.currentTurnIndex = 0;
        
        // إرسال حالة اللعبة المبدئية لكل لاعب
        room.players.forEach(player => {
            io.to(player.socketId).emit('game_started', {
                hand: player.hand,
                money: player.money,
                players: room.players.map(p => ({
                    id: p.id,
                    username: p.username,
                    profilePicture: p.profilePicture,
                    cardCount: p.hand.length,
                    moneyCount: p.money.length,
                    isOwner: p.id === room.ownerId
                })),
                currentTurnId: room.players[room.currentTurnIndex].id,
                pile: room.pile
            });
        });
        emitRoomUpdate(room);
    });

    // رمي ورقة
    socket.on('play_card', ({ roomId, card }) => {
        const player = players[socket.id];
        const room = rooms[roomId];
        if (!player || !room || !room.gameStarted || room.players[room.currentTurnIndex].id !== player.id) {
            socket.emit('error_message', { message: 'ليس دورك للعب.' });
            return;
        }

        const cardIndex = player.hand.findIndex(c => c.rank === card.rank && c.suit === card.suit);
        if (cardIndex === -1) {
            socket.emit('error_message', { message: 'هذه الورقة ليست في يدك.' });
            return;
        }
        
        const playedCard = player.hand[cardIndex];
        if (!isValidMove(playedCard, room.pile)) {
            socket.emit('error_message', { message: 'يجب رمي ورقة من نفس الشكل أو الرقم.' });
            return;
        }

        player.hand.splice(cardIndex, 1);
        room.pile.push(playedCard);
        
        const winner = checkForWinner(room);
        if (winner) {
            winner.wins++;
            io.to(roomId).emit('game_over', { winnerId: winner.id, winnerName: winner.username });
            room.gameStarted = false;
            return;
        }
        
        room.currentTurnIndex = (room.currentTurnIndex + 1) % room.players.length;

        io.to(roomId).emit('game_update', {
            players: room.players.map(p => ({
                id: p.id,
                username: p.username,
                cardCount: p.hand.length,
                moneyCount: p.money.length
            })),
            currentTurnId: room.players[room.currentTurnIndex].id,
            lastPlayedBy: player.id,
            pile: room.pile
        });
    });

    // سحب ورقة
    socket.on('draw_card', ({ roomId }) => {
        const player = players[socket.id];
        const room = rooms[roomId];

        if (!player || !room || !room.gameStarted || room.players[room.currentTurnIndex].id !== player.id) {
            socket.emit('error_message', { message: 'ليس دورك للعب.' });
            return;
        }

        const hasValidCard = player.hand.some(card => isValidMove(card, room.pile));
        if (hasValidCard) {
            socket.emit('error_message', { message: 'لديك ورقة صالحة للرمي، لا يمكنك السحب.' });
            return;
        }

        if (room.deck.length > 0) {
            const newCard = room.deck.shift();
            player.hand.push(newCard);
            socket.emit('card_drawn', { newCard });
            
            room.currentTurnIndex = (room.currentTurnIndex + 1) % room.players.length;

            io.to(roomId).emit('game_update', {
                players: room.players.map(p => ({
                    id: p.id,
                    username: p.username,
                    cardCount: p.hand.length,
                    moneyCount: p.money.length
                })),
                currentTurnId: room.players[room.currentTurnIndex].id
            });
        } else {
            socket.emit('error_message', { message: 'لا توجد أوراق متبقية للسحب.' });
        }
    });

    // شراء ورقة
    socket.on('buy_card', ({ roomId, moneyCard, cardToBuy }) => {
        const player = players[socket.id];
        const room = rooms[roomId];
        if (!player || !room || !room.gameStarted) {
            socket.emit('error_message', { message: 'لا يمكن شراء ورقة الآن.' });
            return;
        }

        const moneyCardIndex = player.money.findIndex(c => c.rank === moneyCard.rank && c.suit === moneyCard.suit);
        const cardToBuyIndex = room.pile.findIndex(c => c.rank === cardToBuy.rank && c.suit === cardToBuy.suit);
        
        if (moneyCardIndex === -1 || cardToBuyIndex === -1) {
            socket.emit('error_message', { message: 'خطأ في الورقة، حاول مرة أخرى.' });
            return;
        }
        
        player.money.splice(moneyCardIndex, 1);
        room.pile.splice(cardToBuyIndex, 1);
        player.hand.push(cardToBuy);

        io.to(roomId).emit('game_update', {
            players: room.players.map(p => ({
                id: p.id,
                username: p.username,
                cardCount: p.hand.length,
                moneyCount: p.money.length,
            })),
            pile: room.pile
        });

        socket.emit('card_bought', { newHand: player.hand, newMoney: player.money });
    });

    // الانفصال
    socket.on('disconnect', () => {
        if (!players[socket.id]) return;

        const player = players[socket.id];
        if (player.roomId && rooms[player.roomId]) {
            const room = rooms[player.roomId];
            room.players = room.players.filter(p => p.id !== player.id);

            if (room.players.length === 0) {
                delete rooms[player.roomId];
                console.log(`تم حذف الغرفة ${player.roomId} لأنها أصبحت فارغة.`);
                updatePublicRooms();
            } else {
                if (room.ownerId === player.id) {
                    room.ownerId = room.players[0].id;
                    console.log(`تم تعيين ${room.players[0].username} كمالك جديد للغرفة ${room.id}`);
                }
                emitRoomUpdate(room);
            }
        }
        console.log(`اللاعب ${player.username} انفصل.`);
        delete players[socket.id];
    });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
    console.log(`الخادم يعمل على المنفذ ${PORT}`);
});