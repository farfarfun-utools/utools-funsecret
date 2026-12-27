<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'

defineProps<{ title: string }>()
const emit = defineEmits<{ cancel: [] }>()
const panel = ref<HTMLDialogElement>()
onMounted(() => panel.value?.showModal())
onBeforeUnmount(() => panel.value?.close())
</script>

<template>
  <dialog ref="panel" class="dialog-backdrop" :aria-label="title" @click.self="emit('cancel')" @cancel.prevent="emit('cancel')">
    <slot />
  </dialog>
</template>
