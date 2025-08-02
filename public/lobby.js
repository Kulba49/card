const socket = io();

// عناصر الصفحة الرئيسية
const profileElement = document.getElementById('player-profile');
const createRoomBtn = document.getElementById('create-room-btn');
const joinRoomBtn = document.getElementById('join-room-btn');
const roomsList = document.getElementById('rooms-list');

// عناصر البروفايل المنبثق
const profileModal = document.getElementById('profile-modal');
const closeModalBtn = profileModal.querySelector('.close-btn');
const saveProfileBtn = document.getElementById('save-profile-btn');
const newUsernameInput = document.getElementById('new-username');
const newProfilePictureInput = document.getElementById('new-profile-picture');
const modalPlayerName = document.getElementById('modal-player-name');
const modalPlayerId = document.getElementById('modal-player-id');
const modalProfilePic = document.getElementById('modal-profile-pic');

// عناصر البريد الوارد والأصدقاء
const addFriendBtn = document.getElementById('add-friend-btn');
const inboxBtn = document.getElementById('inbox-btn');
const inboxModal = document.getElementById('inbox-modal');
const closeInboxBtn = inboxModal.querySelector('.close-btn');
const friendsList = document.getElementById('friends-list');
const inboxList = document.getElementById('inbox-list');

// تحميل بيانات اللاعب من الذاكرة المحلية
const currentPlayerId = localStorage.getItem('playerId');
const currentPlayerName = localStorage.getItem('username');
const currentPlayerPicture = localStorage.getItem('profilePicture');

// دالة لعرض معلومات اللاعب في الواجهة
function displayPlayerInfo() {
    document.getElementById('player-name').textContent = currentPlayerName;
    document.getElementById('player-id').textContent = `ID: ${currentPlayerId}`;
    if (currentPlayerPicture) {
        document.getElementById('profile-pic').src = currentPlayerPicture;
        modalProfilePic.src = currentPlayerPicture;
    }
    modalPlayerName.textContent = currentPlayerName;
    modalPlayerId.textContent = `ID: ${currentPlayerId}`;
}

// إرسال بيانات اللاعب إلى الخادم عند الاتصال
socket.on('connect', () => {
    socket.emit('player_in_lobby', {
        id: currentPlayerId,
        username: currentPlayerName,
        profilePicture: currentPlayerPicture
    });
});

// إظهار نافذة البروفايل المنبثقة
profileElement.addEventListener('click', () => {
    profileModal.style.display = 'block';
});

// إغلاق النوافذ المنبثقة
closeModalBtn.addEventListener('click', () => {
    profileModal.style.display = 'none';
});
closeInboxBtn.addEventListener('click', () => {
    inboxModal.style.display = 'none';
});
window.addEventListener('click', (event) => {
    if (event.target === profileModal) {
        profileModal.style.display = 'none';
    }
    if (event.target === inboxModal) {
        inboxModal.style.display = 'none';
    }
});

// حفظ التغييرات في البروفايل
saveProfileBtn.addEventListener('click', () => {
    const newUsername = newUsernameInput.value.trim();
    const newFile = newProfilePictureInput.files[0];
    const updatedData = {};

    // تحديث اسم المستخدم
    if (newUsername && newUsername !== currentPlayerName) {
        updatedData.username = newUsername;
        localStorage.setItem('username', newUsername);
    }
    
    // تحديث الصورة
    const handleUpdate = (newPicture = null) => {
        if (newPicture) {
            updatedData.profilePicture = newPicture;
            localStorage.setItem('profilePicture', newPicture);
        } else if (newFile === null && updatedData.username) {
            localStorage.removeItem('profilePicture');
            updatedData.profilePicture = null;
        }

        if (Object.keys(updatedData).length > 0) {
            socket.emit('update_profile', updatedData);
            displayPlayerInfo();
            profileModal.style.display = 'none';
            alert('تم حفظ التغييرات بنجاح!');
        } else {
            alert('لا توجد تغييرات للحفظ.');
        }
    };

    if (newFile) {
        const reader = new FileReader();
        reader.onload = (e) => {
            const newPicture = e.target.result;
            handleUpdate(newPicture);
        };
        reader.readAsDataURL(newFile);
    } else {
        handleUpdate();
    }
});


// إضافة الأصدقاء
addFriendBtn.addEventListener('click', () => {
    const friendId = prompt("أدخل ID اللاعب الذي تود إضافته:");
    if (friendId && friendId.trim() !== '') {
        socket.emit('add_friend_request', { friendId: friendId.trim() });
    }
});
socket.on('request_sent', (data) => {
    alert(data.message);
});
socket.on('new_inbox_item', (request) => {
    if (request.type === 'friend_request') {
        const li = document.createElement('li');
        li.innerHTML = `
            <div class="inbox-item">
                <img src="${request.from.profilePicture || '/default-profile.png'}" alt="صورة اللاعب">
                <p>${request.from.username} (ID: ${request.from.id}) يريد أن يصبح صديقك.</p>
                <button class="accept-btn">قبول</button>
                <button class="reject-btn">رفض</button>
            </div>
        `;
        inboxList.appendChild(li);
        li.querySelector('.accept-btn').addEventListener('click', () => {
            socket.emit('friend_response', { fromId: request.from.id, accepted: true });
            li.remove();
            alert(`تم قبول طلب الصداقة من ${request.from.username}`);
        });
        li.querySelector('.reject-btn').addEventListener('click', () => {
            socket.emit('friend_response', { fromId: request.from.id, accepted: false });
            li.remove();
            alert(`تم رفض طلب الصداقة من ${request.from.username}`);
        });
    }
});
socket.on('friends_list_update', (friends) => {
    friendsList.innerHTML = '';
    friends.forEach(friend => {
        const li = document.createElement('li');
        li.innerHTML = `
            <img src="${friend.profilePicture || '/default-profile.png'}" alt="صورة الصديق">
            <span>${friend.username} (ID: ${friend.id})</span>
        `;
        friendsList.appendChild(li);
    });
});

// إظهار نافذة البريد الوارد
inboxBtn.addEventListener('click', () => {
    inboxModal.style.display = 'block';
});


// --- منطق الغرف ---

// عند الضغط على زر إنشاء غرفة
createRoomBtn.addEventListener('click', () => {
    const isPrivate = confirm("هل تريد إنشاء غرفة خاصة؟");
    socket.emit('create_room', { isPrivate });
});

// عند الضغط على زر دخول غرفة
joinRoomBtn.addEventListener('click', () => {
    const roomId = prompt("أدخل كود الغرفة العامة أو الخاصة:");
    if (roomId) {
        socket.emit('join_room', { roomId });
    }
});

// استقبال تأكيد إنشاء الغرفة والانتقال إليها
socket.on('room_created', (data) => {
    alert(`تم إنشاء الغرفة ${data.roomId}`);
    window.location.href = `room.html?id=${data.roomId}`;
});

// استقبال تأكيد الانضمام للغرفة والانتقال إليها
socket.on('join_room_success', (data) => {
    alert(`تم الانضمام إلى الغرفة ${data.roomId}`);
    window.location.href = `room.html?id=${data.roomId}`;
});

// استقبال رسالة خطأ
socket.on('room_join_error', (data) => {
    alert(data.message);
});
socket.on('error_message', (data) => {
    alert(data.message);
});

// استقبال قائمة الغرف العامة المحدثة
socket.on('update_rooms_list', (rooms) => {
    if (!roomsList) return;
    roomsList.innerHTML = '';
    rooms.forEach(room => {
        const li = document.createElement('li');
        li.innerHTML = `
            <span>غرفة ID: ${room.id} (${room.players.length} لاعبين)</span>
            <button class="join-public-room-btn" data-room-id="${room.id}">دخول</button>
        `;
        roomsList.appendChild(li);
    });
    // إضافة مستمع للأزرار الجديدة
    document.querySelectorAll('.join-public-room-btn').forEach(button => {
        button.addEventListener('click', (e) => {
            const roomId = e.target.dataset.roomId;
            socket.emit('join_room', { roomId });
        });
    });
});

// عرض معلومات اللاعب عند تحميل الصفحة
displayPlayerInfo();