<script setup>
// 单选 / 多选标签按钮组。options: [{ value, label, disabled?, title? }]
const props = defineProps({
  modelValue: { type: [String, Number, Array], default: null },
  options: { type: Array, required: true },
  multiple: Boolean,
  cols: { type: Number, default: 0 }, // >0 时按网格排列
})
const emit = defineEmits(['update:modelValue'])

const isOn = v => (props.multiple ? props.modelValue.includes(v) : props.modelValue === v)

function pick(v) {
  if (!props.multiple) return emit('update:modelValue', v)
  const cur = props.modelValue
  if (cur.includes(v)) { if (cur.length > 1) emit('update:modelValue', cur.filter(x => x !== v)) }
  else emit('update:modelValue', [...cur, v])
}
</script>

<template>
  <div class="chips" :class="{ grid: cols > 0 }" :style="cols ? { '--cols': cols } : null">
    <button
      v-for="o in options"
      :key="o.value"
      type="button"
      class="chip"
      :class="{ on: isOn(o.value) }"
      :disabled="o.disabled"
      :title="o.title || o.label"
      :aria-pressed="isOn(o.value)"
      @click="pick(o.value)"
    >{{ o.label }}</button>
  </div>
</template>
