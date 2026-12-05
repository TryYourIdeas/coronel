<script setup lang="ts">
import type { Comment, CommentEntityType } from '~~/shared/types'

const props = defineProps<{ entityType: CommentEntityType, entityId: string }>()

const { data: comments, refresh } = await useFetch<Comment[]>('/api/comments', {
  query: { entityType: props.entityType, entityId: props.entityId },
})

const form = reactive({ author: '', text: '' })

async function addComment() {
  if (!form.author.trim() || !form.text.trim()) return
  await $fetch('/api/comments', {
    method: 'POST',
    body: {
      entityType: props.entityType,
      entityId: props.entityId,
      author: form.author.trim(),
      text: form.text.trim(),
    },
  })
  Object.assign(form, { author: '', text: '' })
  await refresh()
}
</script>

<template>
  <div>
    <form class="card form-stack" @submit.prevent="addComment">
      <label>
        Author
        <input v-model="form.author" placeholder="Your name" required>
      </label>
      <label>
        Comment
        <textarea v-model="form.text" placeholder="Write a comment" required />
      </label>
      <div class="section-actions">
        <button type="submit">Add comment</button>
      </div>
    </form>
    <ul v-if="comments?.length" class="item-list">
      <li v-for="comment in comments" :key="comment.id" class="card column-stack comment">
        <div class="row">
          <strong class="grow">{{ comment.author }}</strong>
          <span class="muted">{{ formatTimestamp(comment.createdAt) }}</span>
        </div>
        <span class="comment-text">{{ comment.text }}</span>
      </li>
    </ul>
    <p v-else class="muted">No comments yet.</p>
  </div>
</template>

<style scoped>
.comment {
  gap: 0.35rem;
}

.comment-text {
  white-space: pre-wrap;
}
</style>
