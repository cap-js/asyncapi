const { describe, test } = require('node:test')
const assert = require('node:assert/strict')
const { getComponentName, addComponent } = require('../../../lib/compile/components/names')

describe('AsyncAPI component identifiers', () => {
    const cases = [
        ['sapit/fulfillment/landscapehub/landscapes/changed/v1', 'sapit_fulfillment_landscapehub_landscapes_changed_v1'],
        ['/leading/trailing/', '_leading_trailing_'],
        ['a//b', 'a__b'],
        ['a~b#c% d:e?f', 'a_b_c__d_e_f'],
        ['é/中文', '____'],
        ['', '_'],
        ['/', '_'],
        ['AZaz09._-', 'AZaz09._-'],
        ['com.sap.Event.v1', 'com.sap.Event.v1'],
        ['__proto__', '__proto__'],
        ['constructor', 'constructor'],
        ['toString', 'toString']
    ]
    for (const [name, expected] of cases) {
        test(`normalizes ${JSON.stringify(name)} without changing valid characters`, () => {
            assert.equal(getComponentName(name), expected)
            assert.match(expected, /^[a-zA-Z0-9.\-_]+$/)
            assert.equal(getComponentName(expected), expected)
        })
    }

    test('checks every ASCII character against the specification allowlist', () => {
        for (let code = 0; code < 128; code++) {
            const character = String.fromCharCode(code)
            const allowed = /^[a-zA-Z0-9.\-_]$/.test(character)
            assert.equal(getComponentName(`a${character}z`), `a${allowed ? character : '_'}z`, `ASCII ${code}`)
        }
    })

    test('adds prototype-like keys as serializable own properties without changing the prototype', () => {
        const components = {}
        for (const name of ['__proto__', 'constructor', 'toString']) {
            const value = { name }
            addComponent(components, name, value, 'message')
            assert.equal(components[name], value)
            assert.ok(Object.hasOwn(components, name))
        }
        assert.equal(Object.getPrototypeOf(components), Object.prototype)
        assert.deepEqual(JSON.parse(JSON.stringify(components)), components)
    })

    for (const names of [['a/b', 'a_b'], ['a_b', 'a/b'], ['a/b', 'a?b'], ['same', 'same'], ['__proto__', '__proto__'], ['', '/']]) {
        test(`rejects collisions for ${JSON.stringify(names)} without overwriting the first component`, () => {
            const components = {}
            const original = { first: true }
            addComponent(components, names[0], original, 'message')
            assert.throws(() => addComponent(components, names[1], {}, 'message'), /Duplicate AsyncAPI message component key/)
            assert.equal(components[getComponentName(names[0])], original)
        })
    }
})
