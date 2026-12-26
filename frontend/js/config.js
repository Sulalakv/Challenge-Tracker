/* Backend URL: local development or production */
window.API_URL = ['localhost', '127.0.0.1'].includes(location.hostname)
    ? 'http://localhost:8000'
    : 'https://challenge-tracker-jz1l.onrender.com';