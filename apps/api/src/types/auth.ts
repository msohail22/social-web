export type AuthUser = {
	id: string;
	name: string;
	username: string;
	email: string;
	bio: string;
	createdAt: string;
	isAdmin: boolean;
};

export type SignUpForm = {
	name: string;
	email: string;
	password: string;
};

export type SignInForm = {
	email: string;
	password: string;
};
