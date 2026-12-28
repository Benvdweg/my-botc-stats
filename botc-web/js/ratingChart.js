/**
 * Rating history chart, used on the player profile.
 */

/**
 * Render rating history chart
 */
export function renderRatingChart(player, container) {
    // Destroy existing chart if any
    if (container.chart) {
        container.chart.destroy();
    }

    const history = player.ratingHistory;
    const gameNumbers = history.map(h => h.gameNumber);
    const ratings = history.map(h => h.rating);
    const overallPcts = history.map(h => h.overallWinPct);
    const goodPcts = history.map(h => h.goodWinPct);
    const evilPcts = history.map(h => h.evilWinPct);

    const ctx = container.getContext('2d');

    container.chart = new Chart(ctx, {
        type: 'line',
        data: {
            labels: gameNumbers,
            datasets: [
                {
                    label: 'Rating',
                    data: ratings,
                    borderColor: '#eab54d',
                    backgroundColor: 'rgba(234, 181, 77, 0.1)',
                    yAxisID: 'y',
                    tension: 0.1,
                    pointRadius: 3,
                },
                {
                    label: 'Won',
                    data: overallPcts,
                    borderColor: '#a08ce0',
                    borderDash: [5, 5],
                    yAxisID: 'y1',
                    tension: 0.1,
                    pointRadius: 2,
                },
                {
                    label: 'Won as Good',
                    data: goodPcts,
                    borderColor: '#72b7f5',
                    borderDash: [5, 5],
                    yAxisID: 'y1',
                    tension: 0.1,
                    pointRadius: 2,
                },
                {
                    label: 'Won as Evil',
                    data: evilPcts,
                    borderColor: '#f57c7a',
                    borderDash: [5, 5],
                    yAxisID: 'y1',
                    tension: 0.1,
                    pointRadius: 2,
                },
            ],
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            interaction: {
                mode: 'index',
                intersect: false,
            },
            plugins: {
                legend: {
                    labels: {
                        color: '#f1eff9',
                    },
                },
                tooltip: {
                    backgroundColor: '#20224a',
                    titleColor: '#f1eff9',
                    bodyColor: '#b0b2d3',
                    borderColor: '#3d437c',
                    borderWidth: 1,
                },
            },
            scales: {
                x: {
                    title: {
                        display: true,
                        text: 'Game',
                        color: '#b0b2d3',
                    },
                    ticks: {
                        color: '#b0b2d3',
                    },
                    grid: {
                        color: '#3d437c',
                    },
                },
                y: {
                    type: 'linear',
                    display: true,
                    position: 'left',
                    title: {
                        display: true,
                        text: 'Rating',
                        color: '#eab54d',
                    },
                    ticks: {
                        color: '#eab54d',
                    },
                    grid: {
                        color: '#3d437c',
                    },
                },
                y1: {
                    type: 'linear',
                    display: true,
                    position: 'right',
                    title: {
                        display: true,
                        text: 'Won (%)',
                        color: '#a08ce0',
                    },
                    ticks: {
                        color: '#a08ce0',
                    },
                    grid: {
                        drawOnChartArea: false,
                    },
                    min: 0,
                    max: 100,
                },
            },
        },
    });
}
