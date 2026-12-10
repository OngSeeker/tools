<script setup>
defineProps({ modelValue: Boolean })
defineEmits(['update:modelValue'])
</script>

<template>
  <label class="px-toggle">
    <span class="txt"><slot /></span>
    <input type="checkbox" :checked="modelValue" @change="$emit('update:modelValue', $event.target.checked)">
    <span class="sw" aria-hidden="true"><i /></span>
  </label>
</template>

<style scoped>
.px-toggle { position: relative; display: flex; align-items: center; gap: 10px; margin-top: 8px; cursor: pointer; user-select: none }
.txt { flex: 1 }
input { position: absolute; opacity: 0; pointer-events: none }
.sw { width: 40px; height: 20px; border: var(--bd2); background: var(--white); padding: 2px; flex: none; box-shadow: 2px 2px 0 var(--ink) }
.sw i { display: block; width: 12px; height: 12px; background: var(--ink); transition: transform .1s steps(3) }
input:checked + .sw { background: var(--green) }
input:checked + .sw i { transform: translateX(20px) }
input:focus-visible + .sw { outline: 3px dashed var(--blue); outline-offset: 2px }
</style>
