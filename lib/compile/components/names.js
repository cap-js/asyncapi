// AsyncAPI 2.0.0 Components Object keys MUST match ^[a-zA-Z0-9\.\-_]+$.
// Component identifiers are independent of channel names and CloudEvents types.
function getComponentName(name) {
    return name.replace(/[^a-zA-Z0-9._-]/g, '_') || '_'
}

function addComponent(components, name, component, kind) {
    const key = getComponentName(name)
    if (Object.hasOwn(components, key)) {
        throw new Error(`Duplicate AsyncAPI ${kind} component key "${key}" for event type "${name}".`)
    }
    // Valid component keys such as __proto__ must be ordinary own properties.
    Object.defineProperty(components, key, {
        value: component, enumerable: true, configurable: true, writable: true
    })
}

module.exports = { getComponentName, addComponent }
