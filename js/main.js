var PALETTE = {
    tractStops: ['#dfe7ff', '#bccbff', '#93a9ff', '#7c5cff', '#5c3ef0', '#311b92'],
    markerFill: '#ff6f61',
    markerStroke: '#5c1f1a',
    markerHighlightFill: '#ff8b7f',
    markerHighlightStroke: '#ffffff',
    countyOutline: '#c7b7ff'
};

var esriAttribution = 'Tiles &copy; Esri &mdash; Esri, DeLorme, NAVTEQ';
var baseLayer = L.layerGroup([
    L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}', {
        minZoom: 0,
        maxZoom: 20,
        attribution: esriAttribution
    }),
    L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Reference/MapServer/tile/{z}/{y}/{x}', {
        minZoom: 0,
        maxZoom: 20,
        attribution: esriAttribution
    })
]);
var tractMinDensity = 0;
var tractMaxDensity = 1;
var INFO_PAGE_SIZE = 2;
var CLUSTER_MAX_RADIUS = 20;

function buildLegendHtml() {
    var html = '';
    html += '<div class="legend-title">Nuisance Violations by Census Tract</div>';
    html += '<div class="legend-subtitle">Rate per 100 Addresses</div>';
    html += '<div class="legend-scale"></div>';
    html += '<div class="legend-labels"><span>' + tractMinDensity.toFixed(1) + '</span><span>' + tractMaxDensity.toFixed(1) + '</span></div>';
    html += '<hr class="ui-divider"><i class="legend-marker"></i><p>Violation</p>';
    return html;
}

var legendPanel = document.getElementById('legend-panel');
var infoPanel = document.getElementById('info-panel');

function refreshLegend() {
    if (legendPanel) {
        legendPanel.innerHTML = buildLegendHtml();
    }
}

// Sidebar info panel controller
var info = {
    update: function (props, type) {
        if (!infoPanel) {
            return;
        }
        if (!props) {
            infoPanel.classList.add('info-empty');
            infoPanel.innerHTML = '<h4>Violation Info</h4><span class="na">Hover over a violation to see details</span>';
        } else if (type === 'violation') {
            infoPanel.classList.remove('info-empty');
            var tract = props._tractInfo;
            var pageStart = props._pageStart || 0;
            var visibleViolations = props.violations.slice(pageStart, pageStart + INFO_PAGE_SIZE);
            var html = '';

            html += '<h4 class="info-address-title">' + (props.Address || 'Unknown address') + '</h4>';

            if (props.violations.length > 1) {
                html += '<br><span class="na">Showing ' + (pageStart + 1) + '-' + Math.min(pageStart + INFO_PAGE_SIZE, props.violations.length) + ' of ' + props.violations.length + '</span>';

                if (pageStart > 0) {
                    html += ' &middot; <a href="#" data-action="prev">Back</a>';
                }

                if (pageStart + INFO_PAGE_SIZE < props.violations.length) {
                    html += ' &middot; <a href="#" data-action="next">More</a>';
                }
            }

            html += '<hr class="ui-divider">';

            visibleViolations.forEach(function (violation, index) {
                html += '<div class="info-entry">';
                html += '<b>Violation Case #: ' + (violation.CaseNo || '—') + '</b><br>';
                html += '<b>Case type:</b> ' + (violation.CaseType || '—') + '<br>';
                html += '<b>Opened:</b> ' + (violation.DateOpened || '—') + '<br>';
                html += '<b>Outcome:</b> ' + (violation.Status || '—');
                html += '</div>';

                if (index < visibleViolations.length - 1) {
                    html += '<hr class="ui-divider">';
                }
            });

            html += '<div class="tract-summary">';
            html += '<h5>Census Tract ' + (tract ? tract.NAME10 : 'Not found') + '</h5>';
            html += '<b>Violation density:</b> ' + (tract && tract.nuis100 !== null ? tract.nuis100.toFixed(1) + ' / 100 addresses' : 'N/A') + '<br>';
            html += '<b>Nuisance cases:</b> ' + (tract ? tract.nuisviol || 0 : 'N/A') + '<br>';
            html += '<b>Housing cases:</b> ' + (tract ? tract.housviol || 0 : 'N/A') + '<br>';
            html += '</div>';

            infoPanel.innerHTML = html;
        }
    }
};

if (infoPanel) {
    infoPanel.addEventListener('click', function (event) {
        var link = event.target.closest('[data-action]');
        var props;
        var nextStart;

        if (!link || !activeViolationLayer) {
            return;
        }

        event.preventDefault();
        event.stopPropagation();

        props = activeViolationLayer.feature.properties;
        nextStart = props._pageStart || 0;

        if (link.getAttribute('data-action') === 'next') {
            nextStart = Math.min(nextStart + INFO_PAGE_SIZE, Math.max(props.violations.length - INFO_PAGE_SIZE, 0));
        } else if (link.getAttribute('data-action') === 'prev') {
            nextStart = Math.max(nextStart - INFO_PAGE_SIZE, 0);
        }

        props._pageStart = nextStart;
        info.update(props, 'violation');
    });
    info.update();
}

function clamp(value, min, max) {
    return Math.max(min, Math.min(max, value));
}

function hexToRgb(hex) {
    var value = hex.replace('#', '');
    return {
        r: parseInt(value.slice(0, 2), 16),
        g: parseInt(value.slice(2, 4), 16),
        b: parseInt(value.slice(4, 6), 16)
    };
}

function interpolateColor(stops, t) {
    var scaled = t * (stops.length - 1);
    var index = Math.floor(scaled);
    var nextIndex = Math.min(index + 1, stops.length - 1);
    var localT = scaled - index;
    var start = hexToRgb(stops[index]);
    var end = hexToRgb(stops[nextIndex]);

    var red = Math.round(start.r + ((end.r - start.r) * localT));
    var green = Math.round(start.g + ((end.g - start.g) * localT));
    var blue = Math.round(start.b + ((end.b - start.b) * localT));

    return 'rgb(' + red + ', ' + green + ', ' + blue + ')';
}

// Continuous ramp adapts by basemap mode and remains distinct from violation markers.
function setColor(density) {
    if (density === null || density === undefined || isNaN(density)) {
        return '#f7f7f7';
    }

    var normalized = tractMaxDensity === tractMinDensity ? 0 : (density - tractMinDensity) / (tractMaxDensity - tractMinDensity);
    normalized = clamp(normalized, 0, 1);
    return interpolateColor(PALETTE.tractStops, normalized);
}

function tractStyle(feature) {
    var zoom = map ? map.getZoom() : 12;
    var fillOpacity;
    var strokeOpacity;

    if (zoom >= 15) {
        fillOpacity = 0.16;
        strokeOpacity = 0.35;
    } else if (zoom >= 13) {
        fillOpacity = 0.32;
        strokeOpacity = 0.5;
    } else {
        fillOpacity = 0.55;
        strokeOpacity = 0.7;
    }

    return {
        fillColor: setColor(feature.properties.nuis100),
        fillOpacity: fillOpacity,
        weight: 1,
        opacity: strokeOpacity,
        color: '#ffffff',
        interactive: false
    };
}

function refreshTractLayerStyle() {
    if (dataLayer) {
        dataLayer.setStyle(tractStyle);
    }
}

function countyOutlineStyle() {
    return {
        color: PALETTE.countyOutline,
        weight: 3,
        opacity: 0.95,
        interactive: false
    };
}

function defaultViolationStyle() {
    return {
        radius: 5,
        fillColor: PALETTE.markerFill,
        color: PALETTE.markerStroke,
        weight: 1,
        opacity: 1,
        fillOpacity: 0.85
    };
}

function highlightedViolationStyle() {
    return {
        radius: 8,
        fillColor: PALETTE.markerHighlightFill,
        color: PALETTE.markerHighlightStroke,
        weight: 2,
        opacity: 1,
        fillOpacity: 1
    };
}

function pointInRing(point, ring) {
    var x = point.lng;
    var y = point.lat;
    var inside = false;

    for (var i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        var xi = ring[i][0];
        var yi = ring[i][1];
        var xj = ring[j][0];
        var yj = ring[j][1];

        var intersects = ((yi > y) !== (yj > y)) &&
            (x < ((xj - xi) * (y - yi) / ((yj - yi) || 1e-12)) + xi);

        if (intersects) {
            inside = !inside;
        }
    }

    return inside;
}

function pointInFeature(point, geometry) {
    if (!geometry) {
        return false;
    }

    if (geometry.type === 'Polygon') {
        if (!pointInRing(point, geometry.coordinates[0])) {
            return false;
        }

        for (var i = 1; i < geometry.coordinates.length; i++) {
            if (pointInRing(point, geometry.coordinates[i])) {
                return false;
            }
        }

        return true;
    }

    if (geometry.type === 'MultiPolygon') {
        for (var j = 0; j < geometry.coordinates.length; j++) {
            if (pointInFeature(point, { type: 'Polygon', coordinates: geometry.coordinates[j] })) {
                return true;
            }
        }
    }

    return false;
}

function buildTractIndex(features) {
    return features.map(function (feature) {
        return {
            properties: feature.properties,
            geometry: feature.geometry,
            bounds: L.geoJson(feature).getBounds()
        };
    });
}

function findTractForLatLng(latlng, tractIndex) {
    for (var i = 0; i < tractIndex.length; i++) {
        var tract = tractIndex[i];

        if (!tract.bounds.contains(latlng)) {
            continue;
        }

        if (pointInFeature(latlng, tract.geometry)) {
            return tract.properties;
        }
    }

    return null;
}

function createViolationGroupKey(feature) {
    var props = feature.properties;
    var coords = feature.geometry.coordinates;
    var address = props.CleanAddress || props.Address || 'Unknown address';
    return address + '|' + coords[0].toFixed(6) + '|' + coords[1].toFixed(6);
}

function aggregateViolationFeatures(features, tractIndex) {
    var groups = {};
    var groupedFeatures = [];

    features.forEach(function (feature) {
        var key = createViolationGroupKey(feature);
        var props = feature.properties;
        var latlng = L.latLng(feature.geometry.coordinates[1], feature.geometry.coordinates[0]);

        if (!groups[key]) {
            groups[key] = {
                type: 'Feature',
                geometry: feature.geometry,
                properties: {
                    Address: props.Address || props.CleanAddress || 'Unknown address',
                    _tractInfo: findTractForLatLng(latlng, tractIndex),
                    _pageStart: 0,
                    violations: []
                }
            };
            groupedFeatures.push(groups[key]);
        }

        groups[key].properties.violations.push({
            CaseNo: props.CaseNo,
            CaseType: props.CaseType,
            DateOpened: props.DateOpened,
            Status: props.Status
        });
    });

    return {
        type: 'FeatureCollection',
        features: groupedFeatures
    };
}

function roundCoordinatePair(pair) {
    return [Number(pair[0].toFixed(6)), Number(pair[1].toFixed(6))];
}

function edgeKey(start, end) {
    var a = roundCoordinatePair(start);
    var b = roundCoordinatePair(end);

    if (a[0] < b[0] || (a[0] === b[0] && a[1] <= b[1])) {
        return a.join(',') + '|' + b.join(',');
    }

    return b.join(',') + '|' + a.join(',');
}

function buildCountyOutline(features) {
    var edgeCounts = {};
    var edgeCoordinates = {};

    features.forEach(function (feature) {
        var ring = feature.geometry.coordinates[0];

        for (var i = 0; i < ring.length - 1; i++) {
            var start = ring[i];
            var end = ring[i + 1];
            var key = edgeKey(start, end);

            edgeCounts[key] = (edgeCounts[key] || 0) + 1;
            edgeCoordinates[key] = [roundCoordinatePair(start), roundCoordinatePair(end)];
        }
    });

    return {
        type: 'FeatureCollection',
        features: Object.keys(edgeCounts)
            .filter(function (key) { return edgeCounts[key] === 1; })
            .map(function (key) {
                return {
                    type: 'Feature',
                    geometry: {
                        type: 'LineString',
                        coordinates: edgeCoordinates[key]
                    },
                    properties: {}
                };
            })
    };
}

// Cluster when markers or cluster icons visually overlap on screen.
var markers = L.markerClusterGroup({
    maxClusterRadius: CLUSTER_MAX_RADIUS,
    showCoverageOnHover: false,
    spiderfyOnMaxZoom: true
});
var map;
var countyOutlineLayer;
var dataLayer;  // hoisted so hover callbacks can reference it
var activeViolationLayer = null;

function getMapFitPadding() {
    var rail = document.querySelector('.ui-rail');
    var rightPadding = rail ? rail.offsetWidth + 24 : 12;

    return {
        paddingTopLeft: [12, 12],
        paddingBottomRight: [rightPadding, 12]
    };
}

function highlightViolationLayer(layer) {
    if (!layer) {
        return;
    }

    layer.setStyle(highlightedViolationStyle());
    if (layer.bringToFront) {
        layer.bringToFront();
    }
}

function resetViolationLayer(layer) {
    if (!layer) {
        return;
    }

    layer.setStyle(defaultViolationStyle());
}

function setActiveViolation(layer) {
    if (activeViolationLayer && activeViolationLayer !== layer) {
        resetViolationLayer(activeViolationLayer);
    }

    activeViolationLayer = layer || null;

    if (layer) {
        highlightViolationLayer(layer);
        info.update(layer.feature.properties, 'violation');
    }
}

function clearActiveViolation() {
    if (activeViolationLayer) {
        resetViolationLayer(activeViolationLayer);
        activeViolationLayer = null;
    }
    info.update();
}

function refreshViolationLayerStyles() {
    markers.eachLayer(function (layer) {
        if (layer && layer.setStyle) {
            resetViolationLayer(layer);
        }
    });

    if (activeViolationLayer) {
        highlightViolationLayer(activeViolationLayer);
        info.update(activeViolationLayer.feature.properties, 'violation');
    }
}

// Load both data files, then build the map once both are ready
$.when(
    $.getJSON("data/codenorm.geojson"),
    $.getJSON("data/violations.geojson")
).done(function(codenormResult, violationsResult) {
    var tractIndex = buildTractIndex(codenormResult[0].features);
    var densities = codenormResult[0].features
        .map(function (feature) { return feature.properties.nuis100; })
        .filter(function (value) { return value !== null && value !== undefined && !isNaN(value); });

    tractMinDensity = Math.min.apply(null, densities);
    tractMaxDensity = Math.max.apply(null, densities);

    dataLayer = L.geoJson(codenormResult[0], { style: tractStyle });
    countyOutlineLayer = L.geoJson(buildCountyOutline(codenormResult[0].features), { style: countyOutlineStyle });

    var groupedViolations = aggregateViolationFeatures(violationsResult[0].features, tractIndex);

    var geojson = L.geoJson(groupedViolations, {
        pointToLayer: function (feature, latlng) {
            return L.circleMarker(latlng, Object.assign({ bubblingMouseEvents: false }, defaultViolationStyle()));
        },
        onEachFeature: function (feature, layer) {
            var p = layer.feature.properties;
            layer.on({
                mouseover: function () {
                    if (activeViolationLayer !== layer) {
                        highlightViolationLayer(layer);
                    }
                    p._pageStart = 0;
                    info.update(p, 'violation');
                },
                mouseout: function () {
                    if (activeViolationLayer !== layer) {
                        resetViolationLayer(layer);
                        if (activeViolationLayer) {
                            info.update(activeViolationLayer.feature.properties, 'violation');
                        } else {
                            info.update();
                        }
                    }
                },
                click: function () {
                    p._pageStart = 0;
                    setActiveViolation(layer);
                }
            });
        }
    });

    markers.addLayer(geojson);

    map = L.map('map', {maxZoom: 20});
    map.fitBounds(markers.getBounds(), getMapFitPadding());
    map.getContainer().classList.add('theme-dark');

    baseLayer.addTo(map);
    countyOutlineLayer.addTo(map);
    dataLayer.addTo(map);
    markers.addTo(map);
    refreshLegend();
    info.update();
    refreshTractLayerStyle();
    map.on('click', function () {
        clearActiveViolation();
    });
    map.on('zoomend', function () {
        refreshTractLayerStyle();
    });

    // Scale bar
    L.control.scale({ imperial: true, metric: true, position: 'bottomleft' }).addTo(map);

    if (countyOutlineLayer) {
        countyOutlineLayer.setStyle(countyOutlineStyle);
    }
    refreshViolationLayerStyles();
});
