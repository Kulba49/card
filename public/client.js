const socket = io();

// التحقق من وجود بيانات سابقة للاعب عند تحميل الصفحة
window.addEventListener('load', () => {
    const savedUsername = localStorage.getItem('username');
    const savedPlayerId = localStorage.getItem('playerId');

    if (savedUsername && savedPlayerId) {
        alert(`مرحباً بعودتك يا ${savedUsername}!`);
        // ننقل اللاعب مباشرة إلى صفحة التجهيز
        window.location.href = 'lobby.html';
    }
});

// التعامل مع نموذج الدخول (عند الضغط على زر "ابدأ")
document.getElementById('login-form').addEventListener('submit', function(event) {
    event.preventDefault();

    const usernameInput = document.getElementById('username');
    const profilePictureInput = document.getElementById('profile-picture');
    const username = usernameInput.value.trim();

    if (!username) {
        alert("الرجاء إدخال اسمك أولاً.");
        return;
    }

    const file = profilePictureInput.files[0];
    let profilePictureBase64 = null;
    const existingId = localStorage.getItem('playerId');

    // دالة لإرسال البيانات إلى الخادم
    const sendLoginData = (pictureBase64) => {
        const playerData = {
            username: username,
            profilePicture: pictureBase64,
            id: existingId
        };
        socket.emit('player_login', playerData);
    };

    if (file) {
        const reader = new FileReader();
        reader.onload = function(e) {
            profilePictureBase64 = e.target.result;
            // حفظ الصورة في LocalStorage قبل الإرسال
            localStorage.setItem('profilePicture', profilePictureBase64);
            sendLoginData(profilePictureBase64);
        };
        reader.readAsDataURL(file);
    } else {
        localStorage.removeItem('profilePicture');
        sendLoginData(null);
    }
});

// استقبال تأكيد نجاح الدخول من الخادم
socket.on('login_success', (data) => {
    // حفظ الـ ID والاسم الجديدين في LocalStorage
    localStorage.setItem('playerId', data.id);
    localStorage.setItem('username', document.getElementById('username').value.trim());

    // الانتقال لصفحة التجهيز
    window.location.href = 'lobby.html';
});

socket.on('error_message', (data) => {
    alert(data.message);
});