/* Backend URL. Local dev uses uvicorn on :8000; after deploying to Render, put your API URL below. */
window.API_URL = ['localhost','127.0.0.1'].includes(location.hostname) ? 'http://localhost:8000' : 'https://YOUR-API.onrender.com';
