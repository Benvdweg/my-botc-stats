/**
 * Settings toggle — colorblind mode
 * Injects a gear button into the page and persists preference in localStorage.
 */
(function() {
    // Inject HTML
    const container = document.createElement('div');
    container.className = 'settings-toggle';
    container.innerHTML = `
        <button class="settings-btn" title="Settings" aria-label="Settings">⚙</button>
        <div class="settings-panel">
            <label>
                <input type="checkbox" id="colorblind-toggle">
                Colorblind mode
            </label>
        </div>
    `;
    document.body.appendChild(container);

    const btn = container.querySelector('.settings-btn');
    const panel = container.querySelector('.settings-panel');
    const checkbox = container.querySelector('#colorblind-toggle');

    // Toggle panel
    btn.addEventListener('click', (e) => {
        e.stopPropagation();
        panel.classList.toggle('open');
    });

    // Close when clicking outside
    document.addEventListener('click', () => {
        panel.classList.remove('open');
    });
    panel.addEventListener('click', (e) => e.stopPropagation());

    // Line colors per chart dataset label. In colorblind mode Good becomes blue,
    // so the Rating line becomes white. Labels not listed keep their own color.
    const CHART_COLORS = {
        'Rating':     { normal: ['#60a5fa', 'rgba(96, 165, 250, 0.1)'], colorblind: ['#ffffff', 'rgba(255, 255, 255, 0.1)'] },
        'Good Win %': { normal: ['#4ade80', 'rgba(74, 222, 128, 0.1)'], colorblind: ['#60a5fa', 'rgba(96, 165, 250, 0.1)'] },
        'Evil Win %': { normal: ['#f87171', 'rgba(248, 113, 113, 0.1)'], colorblind: ['#f97316', 'rgba(249, 115, 22, 0.1)'] },
    };

    // Runs for every chart when it is created and whenever it is updated
    if (window.Chart) {
        Chart.register({
            id: 'colorblindColors',
            beforeUpdate(chart) {
                const mode = checkbox.checked ? 'colorblind' : 'normal';
                chart.data.datasets.forEach(ds => {
                    const colors = CHART_COLORS[ds.label];
                    if (colors) [ds.borderColor, ds.backgroundColor] = colors[mode];
                });
            }
        });
    }

    // Apply colorblind mode
    function applyColorblind(enabled) {
        document.documentElement.setAttribute('data-colorblind', enabled);
        localStorage.setItem('botc-colorblind', enabled);
        checkbox.checked = enabled;

        // Recolor charts that are already open
        if (window.Chart) {
            Object.values(Chart.instances).forEach(chart => chart.update('none'));
        }
    }

    // Load saved preference
    const saved = localStorage.getItem('botc-colorblind') === 'true';
    applyColorblind(saved);

    // Toggle
    checkbox.addEventListener('change', () => {
        applyColorblind(checkbox.checked);
    });
})();
