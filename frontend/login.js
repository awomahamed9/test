// FARO RAG - Login Handler

const loginForm = document.getElementById('login-form');
const errorMessage = document.getElementById('error-message');

// Mock user database might replace with real authentication later
const USERS = {
    'user': {
        password: 'user123',
        role: 'user'
    },
    'admin': {
        password: 'admin123',
        role: 'admin'
    }
};

// Handle login
loginForm.addEventListener('submit', (e) => {
    e.preventDefault();
    
    const username = document.getElementById('username').value.trim();
    const password = document.getElementById('password').value;
    const selectedRole = document.getElementById('role').value;
    
    // Validate credentials
    const user = USERS[username];
    
    if (!user) {
        showError('Username not found');
        return;
    }
    
    if (user.password !== password) {
        showError('Incorrect password');
        return;
    }
    
    if (user.role !== selectedRole) {
        showError(`This user does not have ${selectedRole} privileges`);
        return;
    }
    
    // Login successful
    sessionStorage.setItem('faro_user', username);
    sessionStorage.setItem('faro_role', user.role);
    
    // Redirect based on role
    if (user.role === 'admin') {
        window.location.href = 'admin.html';
    } else {
        window.location.href = 'user.html';
    }
});

function showError(message) {
    errorMessage.textContent = message;
    errorMessage.classList.remove('hidden');
    
    setTimeout(() => {
        errorMessage.classList.add('hidden');
    }, 3000);
}

console.log('🔐 Login system initialized');
console.log('💡 Demo credentials available - see login page');