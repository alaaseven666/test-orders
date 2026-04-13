document.addEventListener('DOMContentLoaded', () => {
    const urlsTextarea = document.getElementById('urls');
    const urlCountSpan = document.getElementById('url-count');
    const orderBtn = document.getElementById('order-btn');
    const fileUpload = document.getElementById('file-upload');

    // Update URL count
    const updateCount = () => {
        const text = urlsTextarea.value.trim();
        const urls = text ? text.split(/\s+/).filter(line => line.length > 0) : [];
        const count = urls.length;
        urlCountSpan.textContent = `${count} URL${count === 1 ? '' : 's'} detected`;
    };

    urlsTextarea.addEventListener('input', updateCount);

    // Handle File Upload
    fileUpload.addEventListener('change', (e) => {
        const file = e.target.files[0];
        if (!file) return;

        function visualFeedback() {
            // Visual feedback for upload
            urlsTextarea.style.borderColor = 'var(--brand-primary)';
            setTimeout(() => {
                urlsTextarea.style.borderColor = 'var(--card-border)';
            }, 1000);
        }

        const fileName = file.name.toLowerCase();
        
        if (fileName.endsWith('.xlsx') || fileName.endsWith('.xls')) {
            const reader = new FileReader();
            reader.onload = (event) => {
                try {
                    const data = new Uint8Array(event.target.result);
                    const workbook = XLSX.read(data, {type: 'array'});
                    const firstSheetName = workbook.SheetNames[0];
                    const worksheet = workbook.Sheets[firstSheetName];
                    const json = XLSX.utils.sheet_to_json(worksheet, {header: 1});
                    
                    // Flatten and extract strings
                    let extractedUrls = [];
                    json.forEach(row => {
                        row.forEach(cell => {
                            if (typeof cell === 'string' && cell.trim() !== '') {
                                extractedUrls.push(cell.trim());
                            }
                        });
                    });
                    
                    urlsTextarea.value = extractedUrls.join('\n');
                    updateCount();
                    visualFeedback();
                } catch (err) {
                    console.error(err);
                    showToast('Error parsing Excel file. Ensure it is a valid .xlsx file.', 'info');
                }
            };
            reader.readAsArrayBuffer(file);
        } else {
            const reader = new FileReader();
            reader.onload = (event) => {
                const content = event.target.result;
                urlsTextarea.value = content;
                updateCount();
                visualFeedback();
            };
            reader.readAsText(file);
        }
        
        // Reset so same file can be uploaded again
        fileUpload.value = '';
    });

    // Handle Order Button
    orderBtn.addEventListener('click', () => {
        const text = urlsTextarea.value.trim();
        // Parse URLs by taking lines, cleaning them up, and ensuring they have a protocol
        const rawLines = text ? text.split(/[\r\n]+/) : [];
        const urls = [];
        for (const line of rawLines) {
            let trimmed = line.trim();
            // remove surrounding quotes if any (common in csv)
            trimmed = trimmed.replace(/^["'](.*)["']$/, '$1').trim();
            // basic check if it is not a header like "URL" or "Domain"
            if (trimmed && trimmed.toLowerCase() !== 'url' && trimmed.toLowerCase() !== 'domain' && trimmed.toLowerCase() !== 'link') {
                if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
                    urls.push(trimmed);
                } else if (trimmed.includes('.')) {
                    urls.push('https://' + trimmed);
                }
            }
        }

        if (urls.length === 0) {
            // Shake effect for empty state
            const card = document.querySelector('.order-card');
            card.style.animation = 'none';
            void card.offsetWidth; // trigger reflow
            card.style.animation = 'shake 0.5s ease-in-out';
            
            // Highlight textarea
            urlsTextarea.focus();
            return;
        }

        // Simulate Loading State
        const originalContent = orderBtn.innerHTML;
        orderBtn.disabled = true;
        orderBtn.innerHTML = `
            <span class="btn-text">Processing...</span>
            <span class="spinner"></span>
        `;
        orderBtn.style.opacity = '0.8';
        orderBtn.style.cursor = 'not-allowed';

        console.log('Order placed for URLs:', urls);
        
        // Notify user about popups
        showToast('Starting sequential URL processing. Please ensure popups are allowed.', 'info');

        let currentIndex = 0;
        
        // Process URLs sequentially through the backend
        function processNextUrl() {
            if (currentIndex < urls.length) {
                orderBtn.innerHTML = `
                    <span class="btn-text">Automating ${currentIndex + 1}/${urls.length}</span>
                    <span class="spinner"></span>
                `;
                
                // Send to backend Playwright automation
                fetch('http://localhost:3000/api/process-url', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ url: urls[currentIndex] })
                })
                .then(res => res.json())
                .catch(err => console.error('Backend error:', err));
                
                currentIndex++;
                
                // 3-second delay between initializing each automation to avoid crushing the backend
                setTimeout(processNextUrl, 3000);
            } else {
                showToast('All URLs are being processed automatically!', 'success');
                orderBtn.innerHTML = originalContent;
                orderBtn.disabled = false;
                orderBtn.style.opacity = '1';
                orderBtn.style.cursor = 'pointer';
                urlsTextarea.value = '';
                updateCount();
            }
        }
        
        // Start the process
        processNextUrl();
    });
});

function showToast(message, type = 'info') {
    const toast = document.createElement('div');
    toast.className = `toast ${type}`;
    toast.innerHTML = `
        <div class="toast-content">
            <span class="toast-icon">${type === 'success' ? '✓' : 'ℹ'}</span>
            <span class="toast-msg">${message}</span>
        </div>
    `;
    document.body.appendChild(toast);

    // Trigger entrance animation
    setTimeout(() => toast.classList.add('visible'), 10);

    // Remove after delay
    setTimeout(() => {
        toast.classList.remove('visible');
        setTimeout(() => toast.remove(), 300);
    }, 4000);
}

// Add Shake and Toast Styles to CSS dynamically
const style = document.createElement('style');
style.textContent = `
    @keyframes shake {
        0%, 100% { transform: translateX(0); }
        25% { transform: translateX(-5px); }
        75% { transform: translateX(5px); }
    }
    .spinner {
        width: 18px;
        height: 18px;
        border: 2px solid rgba(0,0,0,0.1);
        border-top-color: var(--brand-darkest);
        border-radius: 50%;
        animation: spin 0.8s linear infinite;
    }
    @keyframes spin {
        to { transform: rotate(360deg); }
    }
    .toast {
        position: fixed;
        bottom: 2rem;
        right: 2rem;
        background: rgba(var(--brand-dark-rgb), 0.9);
        backdrop-filter: blur(10px);
        border: 1px solid var(--card-border);
        padding: 1rem 1.5rem;
        border-radius: 12px;
        color: white;
        transform: translateY(100px);
        opacity: 0;
        transition: all 0.4s cubic-bezier(0.175, 0.885, 0.32, 1.275);
        z-index: 1000;
        box-shadow: 0 10px 30px rgba(0,0,0,0.5);
    }
    .toast.visible {
        transform: translateY(0);
        opacity: 1;
    }
    .toast.success {
        border-left: 4px solid var(--brand-primary);
    }
    .toast-content {
        display: flex;
        align-items: center;
        gap: 0.8rem;
    }
    .toast-icon {
        color: var(--brand-primary);
        font-weight: bold;
        font-size: 1.2rem;
    }
`;
document.head.appendChild(style);
