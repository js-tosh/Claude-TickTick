import { describe, expect, it } from 'vitest';
import { inviteKey, inviteMessage, isEmail, mailtoUrl } from './invites';

describe('invitations', () => {
  it('names an invitation by what it is for and who it is for, in lower case', () => {
    expect(inviteKey('list', 'L1', ' Bob@Example.COM ')).toBe('list:L1:bob@example.com');
    expect(inviteKey('folder', 'F1', 'a@b.co')).toBe('folder:F1:a@b.co');
  });

  it('accepts ordinary email addresses and rejects the rest', () => {
    for (const ok of ['a@b.co', 'first.last+tag@sub.example.org', ' padded@x.com ']) expect(isEmail(ok)).toBe(true);
    for (const bad of ['', 'nobody', 'a@b', 'a b@c.com', 'a@@b.com', 'a/b@c.com', '@c.com']) expect(isEmail(bad)).toBe(false);
  });

  it('writes an email that says who, what, the role, and what to do', () => {
    const m = inviteMessage({ kind: 'folder', targetName: 'Family trips', email: 'lucia@x.com', role: 'edit', ownerName: 'Jose' });
    expect(m.subject).toBe('Jose shared "Family trips" with you on Just Task-it');
    expect(m.body).toContain('the folder "Family trips"');
    expect(m.body).toContain('add and change tasks');
    expect(m.body).toContain('lucia@x.com');
    expect(m.body).toContain('https://just-task-it-87482.web.app');
    expect(m.body).toContain('side menu');
    expect(m.body).not.toContain('Shared with me');
    expect(inviteMessage({ kind: 'list', targetName: 'Groceries', email: 'a@b.co', role: 'view', ownerName: null }).body).toContain('look at it');
  });

  it('builds a mailto link that carries the address, subject and body', () => {
    const url = mailtoUrl({ subject: 'Hi & "hello"', body: 'line one\nline two' }, 'bob+x@example.com');
    expect(url.startsWith('mailto:bob%2Bx%40example.com?subject=')).toBe(true);
    const params = new URLSearchParams(url.slice(url.indexOf('?') + 1));
    expect(params.get('subject')).toBe('Hi & "hello"');
    expect(params.get('body')).toBe('line one\r\nline two');
  });
});
