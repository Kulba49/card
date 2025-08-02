const socket = io();

// الحصول على ID الغرفة من رابط URL
const urlParams = new URLSearchParams(window.location.search);
const roomId = urlParams.get('id');

// عناصر الواجهة الرئيسية
const roomTitle = document.getElementById('room-title');
const playersList = document.getElementById('players-list');
const startGameBtn = document.getElementById('start-game-btn');
const leaveRoomBtn = document.getElementById('leave-room-btn');
const gameArea = document.querySelector('.game-area');
const playerHandElement = document.getElementById('player-hand');
const playerMoneyElement = document.getElementById('player-money');
const pileElement = document.getElementById('pile');
const deckElement = document.getElementById('deck');
const statusMessage = document.getElementById('status-message');

// عناصر الصوت
const playCardSound = document.getElementById('play-card-sound');
const drawCardSound = document.getElementById('draw-card-sound');
const winSound = document.getElementById('win-sound');
const errorSound = document.getElementById('error-sound');

const currentPlayerId = localStorage.getItem('playerId');

// متغيرات لتخزين اختيار اللاعب للشراء
let selectedCardToBuy = null;
let selectedCardToPay = null;

// --- الدوال المساعدة ---

// دالة لإنشاء عنصر ورقة
function createCardElement(card) {
    const cardEl = document.createElement('div');
    cardEl.classList.add('card', `card-${card.suit}`);
    cardEl.textContent = card.rank;
    return cardEl;
}

// دالة لعرض رسالة حالة
function showStatusMessage(message) {
    statusMessage.textContent = message;
    statusMessage.classList.add('visible');
    setTimeout(() => {
        statusMessage.classList.remove('visible');
    }, 3000);
}

// دالة لعرض أوراق يد اللاعب
function displayHand(hand) {
    playerHandElement.innerHTML = '';
    hand.forEach(card => {
        const cardEl = createCardElement(card);
        cardEl.addEventListener('click', () => {
            socket.emit('play_card', { roomId, card });
        });
        playerHandElement.appendChild(cardEl);
    });
}

// دالة لعرض أوراق المال
function displayMoney(money) {
    playerMoneyElement.innerHTML = '';
    money.forEach(card => {
        const cardEl = createCardElement(card);
        cardEl.addEventListener('click', () => {
            selectedCardToPay = card;
            showStatusMessage('اختر ورقة من الأرض للشراء.');
            // يمكنك إضافة تنسيق لتظليل الورقة المختارة هنا
        });
        playerMoneyElement.appendChild(cardEl);
    });
}

// دالة لعرض الورق الموجود على الكومة
function displayPile(pile) {
    pileElement.innerHTML = '';
    if (pile.length > 0) {
        // نستخدم forEach لربط كل ورقة على الكومة بحدث الشراء
        pile.forEach(card => {
            const cardEl = createCardElement(card);
            cardEl.addEventListener('click', () => {
                if (selectedCardToPay) {
                    selectedCardToBuy = card;
                    socket.emit('buy_card', {
                        roomId,
                        moneyCard: selectedCardToPay,
                        cardToBuy: selectedCardToBuy
                    });
                    // إعادة تعيين المتغيرات بعد الشراء
                    selectedCardToPay = null;
                    selectedCardToBuy = null;
                }
            });
            pileElement.appendChild(cardEl);
        });
    }
}

// --- أحداث Socket.IO ---

// عند الاتصال بالخادم، نطلب بيانات الغرفة
socket.on('connect', () => {
    if (roomId) {
        socket.emit('request_room_data', { roomId, playerId: currentPlayerId });
    } else {
        alert('حدث خطأ: لا يوجد ID للغرفة.');
        window.location.href = 'lobby.html';
    }
});

// تحديث قائمة اللاعبين في الغرفة
socket.on('room_update', (room) => {
    roomTitle.textContent = `الغرفة: ${room.id}`;
    playersList.innerHTML = '';
    room.players.forEach(player => {
        const li = document.createElement('li');
        const isOwner = player.id === room.ownerId;
        const isMe = player.id == currentPlayerId;

        li.innerHTML = `
            <div class="player-info">
                <img src="${player.profilePicture || '/default-profile.png'}" alt="صورة اللاعب">
                <span class="player-name">${player.username}</span>
                ${isOwner ? '<span class="player-owner-badge">👑</span>' : ''}
            </div>
            ${isOwner && !isMe ? `<button class="kick-btn" data-player-id="${player.id}">طرد</button>` : ''}
        `;
        playersList.appendChild(li);
    });

    if (room.ownerId == currentPlayerId) {
        startGameBtn.style.display = 'block';
    } else {
        startGameBtn.style.display = 'none';
    }

    // إضافة مستمع لزر الطرد
    document.querySelectorAll('.kick-btn').forEach(btn => {
        btn.addEventListener('click', (e) => {
            const kickedPlayerId = e.target.dataset.playerId;
            const confirmKick = confirm(`هل أنت متأكد أنك تريد طرد اللاعب ID: ${kickedPlayerId}؟`);
            if (confirmKick) {
                socket.emit('kick_player', { roomId: room.id, kickedPlayerId });
            }
        });
    });
});

// بدء اللعبة
socket.on('game_started', (data) => {
    alert('بدأت اللعبة! تم توزيع الأوراق.');
    startGameBtn.style.display = 'none';
    displayHand(data.hand);
    displayMoney(data.money);
    displayPile(data.pile);
    showStatusMessage(`الدور الأول للاعب ID: ${data.currentTurnId}`);
});

// تحديث حالة اللعبة
socket.on('game_update', (data) => {
    // تحديث أوراق اللاعب إذا كان دوره
    if (data.hand) {
      displayHand(data.hand);
    }
    // تحديث الأوراق على الطاولة
    displayPile(data.pile);
    playCardSound.play();
    if (data.lastPlayedBy) {
        showStatusMessage(`اللاعب ID: ${data.lastPlayedBy} رمى ورقة.`);
    }
    showStatusMessage(`الدور الحالي لـ: ${data.currentTurnId}`);
});

// سحب ورقة
socket.on('card_drawn', (data) => {
    drawCardSound.play();
    showStatusMessage('لقد سحبت ورقة جديدة.');
});

// شراء ورقة
socket.on('card_bought', (data) => {
    playCardSound.play();
    showStatusMessage('تم شراء الورقة بنجاح!');
    displayHand(data.newHand);
    displayMoney(data.newMoney);
});

// انتهاء اللعبة
socket.on('game_over', (data) => {
    winSound.play();
    alert(`انتهت اللعبة! الفائز هو ${data.winnerName}!`);
    const replayBtn = document.createElement('button');
    replayBtn.textContent = 'إعادة اللعب';
    replayBtn.addEventListener('click', () => {
        socket.emit('start_game', { roomId });
    });
    gameArea.appendChild(replayBtn);
});

// رسائل الخطأ
socket.on('error_message', (data) => {
    errorSound.play();
    alert(data.message);
});

// عند طرد اللاعب من الغرفة
socket.on('kicked_from_room', () => {
    alert('لقد تم طردك من الغرفة!');
    window.location.href = 'lobby.html';
});

// --- مستمعات الأحداث (Event Listeners) ---

// زر المغادرة
leaveRoomBtn.addEventListener('click', () => {
    socket.emit('leave_room', { roomId });
    window.location.href = 'lobby.html';
});

// زر بدء اللعبة
startGameBtn.addEventListener('click', () => {
    socket.emit('start_game', { roomId });
});

// عند الضغط على صندوق السحب
deckElement.addEventListener('click', () => {
    socket.emit('draw_card', { roomId });
});