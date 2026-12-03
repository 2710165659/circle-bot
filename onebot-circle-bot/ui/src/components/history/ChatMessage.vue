<script setup lang="ts">
import { computed } from 'vue'
import type { HistoryMessage } from '../../../../shared/LiveMessage.js'
import ContactAvatar from '../groups/ContactAvatar.vue'
import HistoryMessageContent from './HistoryMessageContent.vue'
import { messageText, messageTime } from './historyMessageDisplay.js'

const props = defineProps<{ message: HistoryMessage }>()
const attachmentOnly = computed(() => !props.message.recalled && !messageText(props.message) && props.message.attachments.length === 1)
</script>

<template>
  <li :data-message-id="message.id" class="chat-entry" :class="{ 'chat-entry-sent': message.direction === 'sent' }">
    <ContactAvatar :contact="{ id: message.sender, kind: 'private', name: message.nickname, avatar: message.avatar }" />
    <div class="chat-content">
      <div class="chat-byline"><span class="wrap-anywhere">{{ message.nickname }}</span><time :datetime="message.timestamp">{{ messageTime(message.timestamp) }}</time></div>
      <div :class="attachmentOnly ? 'chat-attachment-only' : 'chat-bubble-body'">
        <HistoryMessageContent :message="message" compact-quote />
      </div>
    </div>
  </li>
</template>
